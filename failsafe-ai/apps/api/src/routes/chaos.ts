import { Router } from "express";
import { chaosController, type ChaosTarget } from "@failsafe-ai/reliability-kit";

const VALID_TARGETS: ChaosTarget[] = ["primary", "secondary", "stripe"];

/**
 * Dev-only by design (mounted only when FAILSAFE_MODE !== "live" — see
 * server.ts) — this exists purely to make the fallback chain and circuit
 * breaker demoable on demand: force a dependency down, show the system
 * route around it, clear it, show recovery.
 */
export function chaosRouter(): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json({ status: chaosController.status() });
  });

  router.post("/:mode", (req, res) => {
    const { mode } = req.params;

    if (mode === "clear") {
      const target = req.body?.target as ChaosTarget | undefined;
      chaosController.clear(target);
      res.json({ status: chaosController.status() });
      return;
    }

    if (!VALID_TARGETS.includes(mode as ChaosTarget)) {
      res.status(400).json({ error: `mode must be one of ${VALID_TARGETS.join(", ")}, or "clear"` });
      return;
    }

    chaosController.forceFailure(mode as ChaosTarget);
    res.json({ status: chaosController.status() });
  });

  return router;
}
