import express from "express";
import {
  createSection,
  getSections,
  getSectionById,
  updateSection,
} from "../controllers/sectionController.js";

const router = express.Router();

router.post("/", createSection);
router.get("/", getSections);
router.get("/:id", getSectionById);
router.patch("/:id", updateSection);

export default router;