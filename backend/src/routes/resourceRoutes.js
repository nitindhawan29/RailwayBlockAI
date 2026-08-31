import express from "express";
import {
  createResourceAvailability,
  getResourceAvailability,
  updateResourceAvailability,
} from "../controllers/resourceAvailabilityController.js";
import {
  createResource,
  getResourceById,
  getResources,
  updateResource,
} from "../controllers/resourceController.js";
import authenticate from "../middleware/authenticate.js";
import authorizeRoles from "../middleware/authorizeRoles.js";

const router = express.Router();

router.use(authenticate);
router.post("/", authorizeRoles("ADMIN"), createResource);
router.get("/", getResources);
router.post(
  "/:id/availability",
  authorizeRoles("ADMIN"),
  createResourceAvailability,
);
router.get("/:id/availability", getResourceAvailability);
router.patch(
  "/:id/availability/:availabilityId",
  authorizeRoles("ADMIN"),
  updateResourceAvailability,
);
router.get("/:id", getResourceById);
router.patch("/:id", authorizeRoles("ADMIN"), updateResource);

export default router;
