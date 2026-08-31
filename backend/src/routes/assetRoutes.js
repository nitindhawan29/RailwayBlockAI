import express from "express";
import {
  createAsset,
  getAssetById,
  getAssets,
  updateAsset,
} from "../controllers/assetController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);

router.post("/", authorizeRoles("ADMIN"), createAsset);
router.get("/", getAssets);
router.get("/:id", getAssetById);
router.patch("/:id", authorizeRoles("ADMIN"), updateAsset);

export default router;
