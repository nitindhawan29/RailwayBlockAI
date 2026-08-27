import express from "express";
import { createSection, getAllSections, getSectionById, updateSection } from "../controllers/sectionController.js";

const router = express.Router();
router.post("/", createSection);
router.get("/", getAllSections);
router.get("/:id", getSectionById);
router.patch("/:id", updateSection);

export default router;