"""Extract an uploaded ZIP archive into a temp directory for analysis."""
from __future__ import annotations

import io
import tempfile
import zipfile
from pathlib import Path


class ZipError(RuntimeError):
    pass


def extract_zip(data: bytes, *, name: str = "upload", work_dir: str | None = None) -> tuple[str, str]:
    """Extract ZIP bytes safely. Returns (extracted_root, repo_name)."""
    dest = Path(work_dir) if work_dir else Path(tempfile.mkdtemp(prefix="strata-zip-"))
    dest.mkdir(parents=True, exist_ok=True)
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise ZipError("Uploaded file is not a valid ZIP archive.") from exc

    dest_resolved = dest.resolve()
    for member in zf.namelist():
        target = (dest / member).resolve()
        if not str(target).startswith(str(dest_resolved)):
            raise ZipError(f"Unsafe path in archive: {member}")
    zf.extractall(dest)

    # If everything lives under a single top folder, descend into it.
    children = [p for p in dest.iterdir() if not p.name.startswith("__MACOSX")]
    dirs = [p for p in children if p.is_dir()]
    root = dirs[0] if len(dirs) == 1 and len([c for c in children if c.is_file()]) == 0 else dest
    repo_name = Path(name).stem or root.name
    return str(root), repo_name
