.PHONY: bootstrap test run batch dashboard evaluate clean

VENV := .venv/bin

bootstrap:
	./scripts/bootstrap.sh

test:
	$(VENV)/python -m pytest tests/ -q

run:
	$(VENV)/python scripts/run_simulation.py config/scenarios/baseline.yaml

batch:
	$(VENV)/python scripts/run_batch_experiment.py

dashboard:
	$(VENV)/python dashboard/serve.py

evaluate:
	$(VENV)/python scripts/evaluate_run.py \
		results/raw/baseline_earthquake_01_metrics.json \
		results/raw/baseline_earthquake_01_events.json

clean:
	rm -rf results/raw/* results/processed/* .pytest_cache ares/__pycache__ tests/__pycache__
	find . -name "*.pyc" -delete
