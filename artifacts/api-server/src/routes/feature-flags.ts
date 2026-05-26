import { Router, type IRouter } from "express";
import { getFlags } from "../lib/featureFlags";

const router: IRouter = Router();

router.get("/feature-flags", (req, res): void => {
  res.json({ flags: getFlags() });
});

export default router;
