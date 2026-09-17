Here are the commands to run the application with the **new Next.js frontend** and the live simulation backend:

---

### Step 1: Start the Backend Simulation Server
In your first PowerShell terminal (from the project root `d:\Hackethon\iitb\codex\ares-x`):

```powershell
.venv\Scripts\python dashboard/serve.py
```
*This launches the FastAPI + WebSocket backend on **`http://localhost:8000`** (WebSocket at `ws://localhost:8000/ws`).*

---

### Step 2: Start the Next.js Frontend
In a **second** PowerShell terminal:

```powershell
cd frontend
npm run dev
```
*This launches the Next.js Mission Command Center on **`http://localhost:3000`**.*

---

### Step 3: Open in Browser
Navigate to:
👉 **[http://localhost:3000](http://localhost:3000)**

---

### What You Can Do in the New Frontend:
- **3D Tactical Map**: Real-time 3D flight paths, battery levels, and comms mesh coverage.
- **Mesh Topology Graph**: Hop-by-hop visual topology connecting back to GCS.
- **Scenario Selector**: Switch between Baseline, Emergency, Failure, Outage, and Wide-Gap scenarios from the control panel dropdown.
- **Live Disturbance Injections**:
  - Click **Inject UAV Crash** to trigger an engine failure and watch dynamic relay healing.
  - Click **Inject RF Packet-Loss Zone** to test communication resilience under jamming.
  - Click **Spawn Critical SOS PoI** to test emerging disaster priority reallocation.
- **Timeline & Replay**: Scrub through mission time or browse recorded historical runs.