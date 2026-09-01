const errorHandler = (err, req, res, next) => {
    const status = err.status || 500;

    if (status >= 500) {
        if (err.expose === true && typeof err.code === "string") {
            console.error("[api-error]", JSON.stringify({
                code: err.code,
                status,
                path: req.originalUrl,
            }));
        } else {
            console.error(err);
        }
    }

    const exposeMessage = status < 500 || err.expose === true;

    res.status(status).json({
        success: false,
        message: exposeMessage ? err.message : "Internal server error",
        ...(err.expose === true && typeof err.code === "string" && {
            code: err.code,
        }),
    });
};

export default errorHandler;
