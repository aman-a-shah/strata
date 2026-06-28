import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useStore } from "./lib/store";
import { useAuth } from "./lib/auth";
import { getHealth } from "./lib/api";
import Landing from "./views/Landing";
import Dashboard from "./views/Dashboard";
import RepoPicker from "./components/RepoPicker";

export default function App() {
  const phase = useStore((s) => s.phase);
  const refresh = useAuth((s) => s.refresh);
  const setRepoPicker = useAuth((s) => s.setRepoPicker);
  const [engine, setEngine] = useState<{ engine: string; model: string; connected: boolean } | null>(null);

  useEffect(() => {
    getHealth()
      .then((h) => setEngine({ engine: h.engine, model: h.model, connected: h.cerebras_connected }))
      .catch(() => setEngine({ engine: "simulation", model: "gemma-4-31b", connected: false }));

    // Load auth state; if we just returned from the GitHub OAuth flow, refresh
    // and open the repo picker, then clean the query string.
    const params = new URLSearchParams(window.location.search);
    const auth = params.get("auth");
    refresh().then(() => {
      if (auth === "ok") setTimeout(() => setRepoPicker(true), 250);
    });
    if (auth) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [refresh, setRepoPicker]);

  const onDashboard = phase !== "idle";

  return (
    <>
    <div className="grain" aria-hidden />
    <RepoPicker />
    {/* View switch is a plain conditional — NOT an AnimatePresence "mode=wait"
        transition. mode=wait gates mounting the next view on the previous view's
        exit-complete callback, which never fired reliably for the Dashboard
        subtree, leaving the homepage unmounted (a black screen) when going back.
        Each view fades in on mount via its own keyed motion.div; the outgoing
        view unmounts immediately, so the target view always renders. */}
    {onDashboard ? (
      <motion.div key="dashboard" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
        <Dashboard engine={engine} />
      </motion.div>
    ) : (
      <motion.div key="landing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
        <Landing engine={engine} />
      </motion.div>
    )}
    </>
  );
}
