# ZORQIL Team Development & Approval Workflow

Welcome to the **ZORQIL** repository (`https://github.com/lingaraj310/zorqil-app`).

The `main` branch is protected and deploys to production. **Do not push directly to `main`.**
All team members must develop on a separate feature branch and submit a **Pull Request (PR)** for review and approval by `@lingaraj310` before anything goes live.

---

## 1. First-Time Local Setup

1. Accept your GitHub collaborator invite (or fork the repository).
2. Clone the repository:
   ```powershell
   git clone https://github.com/lingaraj310/zorqil-app.git
   cd zorqil-app
   ```
3. Set up **Frontend**:
   ```powershell
   cd frontend
   npm install
   ```
4. Set up **Backend** (Python 3.12):
   ```powershell
   cd ..\backend
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   ```
5. Run locally:
   ```powershell
   cd ..
   .\scripts\start_dev.ps1
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:8000`

---

## 2. Starting a New Webpage Task

Always sync `main` first and create your own branch (`feature/<your-name>-<task>`):

```powershell
git checkout main
git pull origin main
git checkout -b feature/member1-ui-update
```

---

## 3. Testing Before Sending Your Request

Before committing and opening a Pull Request, verify the production frontend build passes cleanly:

```powershell
cd frontend
npm run build
```

Make sure you never commit `.env`, database files (`*.db`), tokens, or passwords.

---

## 4. Submitting Your Update for Approval (Pull Request)

1. Stage, commit, and push **your branch** (not `main`):
   ```powershell
   git add .
   git commit -m "Describe your webpage update clearly"
   git push -u origin feature/member1-ui-update
   ```
2. Open `https://github.com/lingaraj310/zorqil-app` on GitHub and click **Compare & pull request** (`base: main` ← `compare: feature/member1-ui-update`).
3. Fill out the PR checklist and click **Create pull request**.
4. Wait for:
   - Automated checks (`Frontend Build & Typecheck` and `Backend Pytest Suite`) to turn green.
   - Review & approval from `@lingaraj310`.
5. Once `@lingaraj310` approves and merges your PR into `main`, your update is published live.
