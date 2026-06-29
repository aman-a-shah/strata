"""Headless-browser screenshot capture for the UX agent.

Layered + defensive by design — capture should *enhance* an analysis, never
break one. The strategy order is:

1. **live**       — render the app in headless Chromium (Playwright) and shoot
                    desktop + mobile viewports.
                    * static sites   → served from a local directory, zero install.
                    * framework apps → install deps with the project's package
                                       manager, start its dev server, parse the
                                       URL it prints, then screenshot it.
2. **repo-image** — fall back to UI screenshots already committed to the repo.
3. **none**       — nothing capturable; the orchestrator uses the grounded sim.

Every path is fully guarded and time-boxed; failure degrades to the next tier
and records *why* in ``CaptureResult.notes`` so the UI can explain it.
"""
from __future__ import annotations

import asyncio
import base64
import contextlib
import functools
import mimetypes
import os
import re
import shutil
import signal
import threading
from dataclasses import dataclass, field
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from typing import Awaitable, Callable

from ..config import Settings
from ..ingestion.walker import RepoBundle
from .interface import InterfaceDetection

Progress = Callable[[str], Awaitable[None]]

# (label, viewport-key, width, height)
_VIEWPORTS = [
    ("Desktop", "desktop", 1440, 900),
    ("Mobile", "mobile", 390, 844),
]

# matches the localhost URL a dev server prints on boot (Vite/Next/CRA/…)
_URL_RE = re.compile(rb"(https?)://(localhost|127\.0\.0\.1|0\.0\.0\.0):(\d+)")

_SCREENSHOT_HINTS = (
    "screenshot", "screen", "preview", "demo", "ui", "app", "dashboard",
    "home", "page", "landing", "interface", "mockup", "capture",
)
_SCREENSHOT_DIRS = ("screenshot", "screenshots", "docs", "doc", "assets", "media", ".github")


@dataclass
class CapturedShot:
    id: str
    label: str
    route: str = "/"
    viewport: str = "desktop"
    width: int = 0
    height: int = 0
    data_uri: str = ""


@dataclass
class CaptureResult:
    shots: list[CapturedShot] = field(default_factory=list)
    method: str = "none"          # "live" | "repo-image" | "none"
    served_url: str | None = None
    notes: str = ""


async def _noop_progress(_: str) -> None:  # pragma: no cover
    return None


# --------------------------------------------------------------------------- #
# Public entry point
# --------------------------------------------------------------------------- #
async def capture_interface(
    bundle: RepoBundle,
    detection: InterfaceDetection,
    settings: Settings,
    on_progress: Progress | None = None,
) -> CaptureResult:
    """Best-effort capture. Never raises."""
    progress = on_progress or _noop_progress
    notes = "Live capture disabled or no interface detected."

    if detection.has_interface and settings.enable_ui_capture:
        # The dev-server path includes a dependency install, so it needs a far
        # bigger ceiling than a static screenshot.
        if detection.method == "dev-server":
            overall = settings.ui_install_timeout + settings.ui_devserver_timeout + settings.ui_capture_timeout + 15
        else:
            overall = settings.ui_capture_timeout + 10
        try:
            live = await asyncio.wait_for(
                _capture_live(bundle, detection, settings, progress),
                timeout=overall,
            )
            if live and live.shots:
                return live
            notes = (live.notes if live else "") or "Live capture produced no frames."
        except asyncio.TimeoutError:
            notes = "Live capture timed out."
        except Exception as exc:  # noqa: BLE001
            notes = f"Live capture error: {type(exc).__name__}: {exc}"

    # fall back to screenshots already in the repo
    repo = _capture_repo_images(bundle)
    if repo.shots:
        repo.notes = repo.notes or notes
        return repo

    return CaptureResult(method="none", notes=notes)


# --------------------------------------------------------------------------- #
# 1) Live capture
# --------------------------------------------------------------------------- #
async def _capture_live(
    bundle: RepoBundle, detection: InterfaceDetection, settings: Settings, progress: Progress,
) -> CaptureResult | None:
    try:
        from playwright.async_api import async_playwright  # type: ignore
    except ImportError:
        return CaptureResult(notes="Playwright is not installed (pip install playwright && playwright install chromium).")

    if detection.method == "static" and detection.static_dir:
        await progress("Serving the static site in a headless browser…")
        server, base_url = _serve_static(detection.static_dir)
        try:
            shots = await _shoot(async_playwright, base_url, detection.routes, goto_timeout=12000)
            if not shots:
                return CaptureResult(notes="The static site rendered no visible content.")
            return CaptureResult(shots=shots, method="live", served_url=base_url,
                                 notes="Rendered the static site in headless Chromium.")
        finally:
            with contextlib.suppress(Exception):
                server.shutdown()

    if detection.method == "dev-server":
        if not settings.ui_capture_install:
            return CaptureResult(notes="Framework app needs a dev server; set ui_capture_install=true to render it live.")
        return await _capture_dev_server(bundle, detection, settings, progress, async_playwright)

    return None


async def _capture_dev_server(
    bundle: RepoBundle, detection: InterfaceDetection, settings: Settings,
    progress: Progress, async_playwright,
) -> CaptureResult | None:
    proj = detection.project_dir or bundle.root

    # Pick a package manager that actually exists on this machine.
    pm = detection.package_manager or "npm"
    if not shutil.which(pm):
        pm = "npm"
    if not shutil.which(pm):
        return CaptureResult(notes=f"No package manager available ({pm} not found on PATH).")

    # --- install ---------------------------------------------------------- #
    await progress(f"Installing dependencies ({pm} install)…")
    install_cmd = _install_cmd(pm)
    try:
        proc = await asyncio.create_subprocess_exec(
            *install_cmd, cwd=proj,
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
        )
        rc = await asyncio.wait_for(proc.wait(), timeout=settings.ui_install_timeout)
    except asyncio.TimeoutError:
        with contextlib.suppress(Exception):
            proc.kill()
        return CaptureResult(notes=f"`{' '.join(install_cmd)}` timed out after {settings.ui_install_timeout:.0f}s.")
    except Exception as exc:  # noqa: BLE001
        return CaptureResult(notes=f"Dependency install failed: {type(exc).__name__}: {exc}")
    if rc != 0 and not os.path.isdir(os.path.join(proj, "node_modules")):
        return CaptureResult(notes=f"`{' '.join(install_cmd)}` exited with code {rc}.")

    # --- start the dev server, then read the URL it prints ---------------- #
    await progress("Starting the dev server…")
    run_cmd = detection.run_command or _run_fallback(pm)
    env = {
        **os.environ,
        "BROWSER": "none", "CI": "1", "NO_COLOR": "1", "FORCE_COLOR": "0",
        "NODE_ENV": "development", "PORT": str(detection.dev_port or 3000),
    }
    try:
        server = await asyncio.create_subprocess_exec(
            *run_cmd, cwd=proj, env=env,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
            start_new_session=True,  # own process group, so we can kill the whole tree
        )
    except Exception as exc:  # noqa: BLE001
        return CaptureResult(notes=f"Could not start dev server: {type(exc).__name__}: {exc}")

    try:
        try:
            url = await asyncio.wait_for(_read_dev_url(server), timeout=settings.ui_devserver_timeout)
        except asyncio.TimeoutError:
            url = None
        if not url:
            return CaptureResult(notes=f"`{' '.join(run_cmd)}` did not report a local URL in time.")

        port = int(url.rsplit(":", 1)[1])
        printed_host = url.split("://", 1)[1].rsplit(":", 1)[0]
        if not await _wait_for_port(printed_host, port, timeout=14.0):
            return CaptureResult(notes=f"Dev server URL {url} never became reachable.")

        await progress("Screenshotting the running app…")
        await asyncio.sleep(1.5)  # let the first render / on-demand compile settle
        shots = await _shoot(async_playwright, url, detection.routes, goto_timeout=25000)
        if not shots:
            return CaptureResult(notes="The dev server rendered no visible content.")
        return CaptureResult(shots=shots, method="live", served_url=url,
                             notes=f"Ran `{' '.join(run_cmd)}` and rendered the live app.")
    finally:
        _terminate_tree(server)
        with contextlib.suppress(Exception):
            await asyncio.wait_for(server.wait(), timeout=4.0)


def _install_cmd(pm: str) -> list[str]:
    return {
        "pnpm": ["pnpm", "install", "--prefer-offline"],
        "yarn": ["yarn", "install"],
        "bun": ["bun", "install"],
    }.get(pm, ["npm", "install", "--no-audit", "--no-fund", "--silent"])


def _run_fallback(pm: str) -> list[str]:
    return {
        "pnpm": ["pnpm", "run", "dev"],
        "yarn": ["yarn", "dev"],
        "bun": ["bun", "run", "dev"],
    }.get(pm, ["npm", "run", "dev"])


async def _read_dev_url(proc) -> str | None:
    """Read the dev server's stdout until it prints a local URL, preserving the
    host it advertised (some servers bind localhost→IPv6 only, so 127.0.0.1
    would be refused)."""
    assert proc.stdout is not None
    while True:
        line = await proc.stdout.readline()
        if not line:
            return None  # process ended without a URL
        m = _URL_RE.search(line)
        if m:
            scheme = m.group(1).decode()
            host = m.group(2).decode()
            port = m.group(3).decode()
            if host == "0.0.0.0":
                host = "localhost"
            return f"{scheme}://{host}:{port}"


def _terminate_tree(proc) -> None:
    with contextlib.suppress(Exception):
        os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    with contextlib.suppress(Exception):
        proc.terminate()


# Injected into the page to drive every JS-driven animation to a stable frame.
# Playwright's `animations="disabled"` and our CSS override only settle CSS
# animations/transitions; the dominant animation engines on modern sites are
# JS-driven (framer-motion, GSAP, Web Animations API) and are *not* covered by
# our CSS override. Left running, they make a still screenshot land mid-fade /
# mid-transform — content half-visible, text blurred — which the vision model
# then critiques as if it were a design defect. We settle them best-effort:
#   1. Web Animations API — finite animations (framer-motion `whileInView`
#      reveals, most enter transitions) are fast-forwarded to their END state so
#      revealed content is fully shown; infinite/looping ones are paused so they
#      stop blurring the frame. This also covers framer-motion's loop, which
#      schedules through the WAAPI for opacity/transform.
#   2. media — <video> is paused, removing the most common moving element.
# (We deliberately do NOT stub requestAnimationFrame globally: canvas apps that
# clear-and-redraw each frame would freeze on a blank frame, making the capture
# worse, not better.)
_FREEZE_ANIMATIONS_JS = """() => {
    try {
        const anims = (document.getAnimations && document.getAnimations()) || [];
        for (const a of anims) {
            try {
                const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
                if (t && t.iterations === Infinity) { a.pause(); }
                else { a.finish(); }
            } catch (e) { try { a.pause(); } catch (_) {} }
        }
    } catch (e) {}
    try {
        for (const v of Array.from(document.querySelectorAll('video'))) {
            try { v.pause(); v.autoplay = false; } catch (e) {}
        }
    } catch (e) {}
}"""


async def _freeze_animations(page) -> None:
    """Drive every JS-driven animation on the page to a stable frame. Best-effort."""
    with contextlib.suppress(Exception):
        await page.evaluate(_FREEZE_ANIMATIONS_JS)


async def _settle_page(page) -> None:
    """Coax a page into a fully-painted, *motionless* state before a screenshot.

    Modern sites reveal content on scroll (IntersectionObserver / framer-motion
    ``whileInView``), lazy-load images, and animate with JS engines that a
    ``full_page`` screenshot would otherwise catch mid-motion. We fix that by:
    freezing CSS animations/transitions, waiting for fonts, stepping through the
    whole page to trigger every reveal + lazy image, forcing images to load
    eagerly and awaiting them, settling all JS-driven animations to a stable
    frame, then scrolling back to the top. Every step is best-effort and never
    raises.
    """
    with contextlib.suppress(Exception):
        await page.add_style_tag(content=(
            "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;"
            "transition-duration:0s!important;transition-delay:0s!important;}"
            "html{scroll-behavior:auto!important;}"
        ))
    with contextlib.suppress(Exception):
        await page.evaluate("async () => { if (document.fonts && document.fonts.ready) { await document.fonts.ready; } }")
    # Step through the full height so reveal-on-scroll + lazy content all fire.
    with contextlib.suppress(Exception):
        await page.evaluate(
            """async () => {
                const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
                const height = () => (document.body ? document.body.scrollHeight : 0);
                const step = Math.max(320, Math.floor(window.innerHeight * 0.85));
                for (let y = 0; y < height(); y += step) { window.scrollTo(0, y); await sleep(50); }
                window.scrollTo(0, height()); await sleep(90);
                window.scrollTo(0, 0); await sleep(90);
            }"""
        )
    # Force lazy <img> to load now, then wait for them to finish decoding.
    with contextlib.suppress(Exception):
        await page.evaluate(
            """async () => {
                const imgs = Array.from(document.images || []);
                imgs.forEach((i) => { try { i.loading = 'eager'; i.decoding = 'sync'; } catch (e) {} });
                await Promise.all(imgs.map((i) => i.complete ? Promise.resolve() :
                    new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); })));
            }"""
        )
    # Settle JS-driven animations now that scroll has triggered every reveal, so
    # finite enter animations land on their END state and loops stop moving.
    await _freeze_animations(page)
    with contextlib.suppress(Exception):
        await page.wait_for_timeout(250)
    # A second pass catches anything the first pass kicked off (chained reveals).
    await _freeze_animations(page)
    with contextlib.suppress(Exception):
        await page.wait_for_timeout(180)


async def _shoot(
    async_playwright, base_url: str, routes: list[str], *, goto_timeout: int,
) -> list[CapturedShot]:
    """Capture a single full-page desktop screenshot of the primary route.

    Desktop-only and one route by design: the UX agent makes exactly one vision
    call over this frame, so capture stays fast and never holds the swarm back.
    """
    routes = routes or ["/"]
    route = routes[0]
    _vlabel, vkey, w, h = _VIEWPORTS[0]  # Desktop
    url = base_url.rstrip("/") + "/" + route.lstrip("/")
    route_label = "Home" if route in ("/", "") else route.strip("/").replace("/", " · ")
    shots: list[CapturedShot] = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--no-sandbox"])
        try:
            page = await browser.new_page(
                viewport={"width": w, "height": h}, device_scale_factor=1, reduced_motion="reduce",
            )
            try:
                with contextlib.suppress(Exception):
                    await page.goto(url, wait_until="domcontentloaded", timeout=goto_timeout)
                # wait until the app actually paints something (SPAs render after load)
                with contextlib.suppress(Exception):
                    await page.wait_for_function(
                        "document.body && document.body.innerText.trim().length > 4",
                        timeout=7000,
                    )
                # Scroll the whole page so reveal-on-scroll + lazy content all
                # fire and animations settle, then take one full-page shot.
                await _settle_page(page)
                png = await page.screenshot(full_page=True, type="png", animations="disabled")
                if not _looks_blank(png):
                    b64 = base64.b64encode(png).decode()
                    shots.append(CapturedShot(
                        id=f"shot-{vkey}-0",
                        label=f"{route_label} · Desktop",
                        route=route, viewport=vkey, width=w, height=h,
                        data_uri=f"data:image/png;base64,{b64}",
                    ))
            finally:
                with contextlib.suppress(Exception):
                    await page.close()
        finally:
            with contextlib.suppress(Exception):
                await browser.close()
    return shots


def _looks_blank(png: bytes) -> bool:
    # A fully blank page compresses to a tiny PNG; treat very small images as empty.
    return len(png) < 2500


async def _wait_for_port(host: str, port: int, *, timeout: float) -> bool:
    # Try every plausible loopback host — a dev server may listen on IPv6 only,
    # IPv4 only, or both depending on the framework and platform.
    candidates = list(dict.fromkeys([host, "localhost", "127.0.0.1", "::1"]))
    loop = asyncio.get_event_loop()
    deadline = loop.time() + timeout
    while loop.time() < deadline:
        for h in candidates:
            try:
                reader, writer = await asyncio.wait_for(asyncio.open_connection(h, port), timeout=1.0)
                writer.close()
                with contextlib.suppress(Exception):
                    await writer.wait_closed()
                return True
            except (OSError, asyncio.TimeoutError):
                continue
        await asyncio.sleep(0.4)
    return False


def _serve_static(directory: str) -> tuple[ThreadingHTTPServer, str]:
    """Serve ``directory`` on an ephemeral localhost port in a daemon thread."""
    handler = functools.partial(_QuietHandler, directory=directory)
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, f"http://127.0.0.1:{port}"


class _QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args, **kwargs):  # silence request logging
        return


# --------------------------------------------------------------------------- #
# 2) Repo images
# --------------------------------------------------------------------------- #
def _capture_repo_images(bundle: RepoBundle, *, limit: int = 4, max_bytes: int = 4_000_000) -> CaptureResult:
    candidates = [rel for rel in bundle.images if _looks_like_screenshot(rel)]
    candidates.sort(key=lambda r: (-_screenshot_score(r), r))
    shots: list[CapturedShot] = []
    for rel in candidates:
        if len(shots) >= limit:
            break
        abs_path = os.path.join(bundle.root, rel)
        try:
            size = os.path.getsize(abs_path)
            if size > max_bytes or rel.lower().endswith(".svg"):
                continue
            with open(abs_path, "rb") as fh:
                raw = fh.read()
        except OSError:
            continue
        mime = mimetypes.guess_type(abs_path)[0] or "image/png"
        b64 = base64.b64encode(raw).decode()
        shots.append(CapturedShot(
            id=f"repo-shot-{len(shots)}",
            label=os.path.basename(rel),
            route=rel, viewport="desktop",
            data_uri=f"data:{mime};base64,{b64}",
        ))
    if shots:
        return CaptureResult(shots=shots, method="repo-image",
                             notes="Analyzed UI screenshots committed to the repository.")
    return CaptureResult(method="none")


def _looks_like_screenshot(rel: str) -> bool:
    low = rel.lower()
    if not low.endswith((".png", ".jpg", ".jpeg", ".webp")):
        return False
    return _screenshot_score(rel) > 0


def _screenshot_score(rel: str) -> int:
    low = rel.lower()
    score = 0
    if any(h in low for h in _SCREENSHOT_HINTS):
        score += 2
    parts = low.replace("\\", "/").split("/")
    if any(any(d == p or d in p for d in _SCREENSHOT_DIRS) for p in parts[:-1]):
        score += 1
    return score
