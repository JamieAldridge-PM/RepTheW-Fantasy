import { Router, type IRouter } from "express";
import healthRouter from "./health";
import usersRouter from "./users";
import authRouter from "./auth";
import playersRouter from "./players";
import slatesRouter from "./slates";
import gamesRouter from "./games";
import lineupsRouter from "./lineups";
import leaguesRouter from "./leagues";
import leaderboardRouter from "./leaderboard";
import adminRouter from "./admin";
import liveRouter from "./live";
import futuresRouter from "./futures";
import featureFlagsRouter from "./feature-flags";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(usersRouter);
router.use(playersRouter);
router.use(slatesRouter);
router.use(gamesRouter);
router.use(lineupsRouter);
router.use(leaguesRouter);
router.use(leaderboardRouter);
router.use(adminRouter);
router.use(liveRouter);
router.use(futuresRouter);
router.use(featureFlagsRouter);

export default router;
