import express from "express";
import prisma from "../config/prisma.js";

const router = express.Router();

router.get("/", async (req, res, next) => {
    try {
        await prisma.$queryRaw`SELECT 1`;

        res.json({
            success: true,
            message: "Backend and database are working"
        });
    } catch (error) {
        next(error);
    }
});

export default router;