# INVENTRA — RFID Retail Inventory Management Platform

## Tech Stack
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Three.js, Lucide React
- **Backend:** Python 3.12, FastAPI, Uvicorn (ASGI + Native WebSockets), Pydantic v2, SQLAlchemy 2.0, `openpyxl`
- **Database:** PostgreSQL 16 ready (`docker-compose.yml`) with zero-setup local SQLite default (`inventra.db`)

## Seeded Login Credentials (Standard Username & Password)
| Role | Username | Password | Access Scope |
| :--- | :--- | :--- | :--- |
| Store Manager (Primary) | `user` | `123456` | Full Dashboard, Settings, GST Reports, Purge Simulation Data |
| Floor Staff | `staff` | `Staff@2026` | Handheld RFID Scanning, EPC Encoding, Warehouse Transfers, Returns |
| POS Cashier | `cashier` | `Cashier@2026` | POS Billing Terminal, Sales History, Returns |

## Quick Start (Windows PowerShell)
### Option 1: Single Command
```powershell
.\scripts\start_dev.ps1
```

### Option 2: Manual Terminals
**Backend (Port 8000):**
```powershell
cd d:\INVENTRA\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
**Frontend (Port 5173):**
```powershell
cd d:\INVENTRA\frontend
npm run dev
```

Open `http://localhost:5173` (Swagger API docs at `http://localhost:8000/docs`).

## Switching to PostgreSQL 16
```powershell
docker compose up -d postgres
$env:DATABASE_URL="postgresql+psycopg://inventra:inventra_pass@localhost:5432/inventra_db"
```
# INVENTRA — RFID Retail Inventory Management Platform

## Tech Stack
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Three.js, Lucide React
- **Backend:** Python 3.12, FastAPI, Uvicorn (ASGI + Native WebSockets), Pydantic v2, SQLAlchemy 2.0, `openpyxl`
- **Database:** PostgreSQL 16 ready (`docker-compose.yml`) with zero-setup local SQLite default (`inventra.db`)

## Seeded Login Credentials (Standard Username & Password)
| Role | Username | Password | Access Scope |
| :--- | :--- | :--- | :--- |
| Store Manager (Primary) | `user` | `123456` | Full Dashboard, Settings, GST Reports, Purge Simulation Data |
| Floor Staff | `staff` | `Staff@2026` | Handheld RFID Scanning, EPC Encoding, Warehouse Transfers, Returns |
| POS Cashier | `cashier` | `Cashier@2026` | POS Billing Terminal, Sales History, Returns |

## Quick Start (Windows PowerShell)
### Option 1: Single Command
```powershell
.\scripts\start_dev.ps1
```

### Option 2: Manual Terminals
**Backend (Port 8000):**
```powershell
cd d:\INVENTRA\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
**Frontend (Port 5173):**
```powershell
cd d:\INVENTRA\frontend
npm run dev
```

Open `http://localhost:5173` (Swagger API docs at `http://localhost:8000/docs`).

## Switching to PostgreSQL 16
```powershell
docker compose up -d postgres
$env:DATABASE_URL="postgresql+psycopg://inventra:inventra_pass@localhost:5432/inventra_db"
```

