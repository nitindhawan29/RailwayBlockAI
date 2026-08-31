import express from "express";
import {
  createSection,
  getSections,
  getSectionById,
  updateSection,
} from "../controllers/sectionController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);

router.post("/", authorizeRoles("ADMIN"), createSection);
router.get("/", getSections);
router.get("/:id", getSectionById);
router.patch("/:id", authorizeRoles("ADMIN"), updateSection);

export default router;
