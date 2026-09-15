FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY ares/ ares/
COPY config/ config/
COPY scripts/ scripts/
COPY dashboard/ dashboard/

RUN mkdir -p results/raw results/processed results/figures

CMD ["python", "scripts/run_simulation.py", "config/scenarios/baseline.yaml"]
