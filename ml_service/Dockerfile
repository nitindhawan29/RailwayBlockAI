# Production-ready lightweight Python 3.10 slim image
FROM python:3.10-slim

# Prevent Python from writing .pyc files & enable unbuffered logging stdout/stderr
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Set workspace directory inside container
WORKDIR /app

# Install essential system packages required for ML dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements file first to leverage Docker layer caching
COPY requirements.txt .

# Install Python packages
RUN pip install --no-cache-dir -r requirements.txt

# Copy the models directory containing all 15 .pkl files and main.py application
COPY models /app/models
COPY data /app/data
COPY optimizer /app/optimizer
COPY main.py /app/main.py

# Expose container port for FastAPI
EXPOSE 8000

# Start Uvicorn production ASGI server
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
