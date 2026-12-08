import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Moon,
  Radio,
  ShieldCheck,
  ShoppingBag,
  Sun,
  User,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

interface RolePreset {
  id: "manager" | "staff" | "cashier";
  roleName: "Store Manager" | "Floor Staff" | "POS Cashier";
  username: string;
  password: string;
  icon: React.ElementType;
  scope: string;
}

const PRESET_ROLES: RolePreset[] = [
  {
    id: "manager",
    roleName: "Store Manager",
    username: "user",
    password: "123456",
    icon: ShieldCheck,
    scope: "Inventory overview, 3D floor view, settings & GST reports",
  },
  {
    id: "staff",
    roleName: "Floor Staff",
    username: "staff",
    password: "Staff@2026",
    icon: Radio,
    scope: "RFID scanning, tag encoding, warehouse & restock",
  },
  {
    id: "cashier",
    roleName: "POS Cashier",
    username: "cashier",
    password: "Cashier@2026",
    icon: ShoppingBag,
    scope: "POS billing terminal, receipts & returns",
  },
];

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [username, setUsername] = useState("user");
  const [password, setPassword] = useState("123456");
  const [showPassword, setShowPassword] = useState(false);
  const [selectedRole, setSelectedRole] = useState<"manager" | "staff" | "cashier">("manager");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverHealth, setServerHealth] = useState<{
    online: boolean;
    envMode?: string;
    dialect?: string;
  }>({ online: false });

  useEffect(() => {
    let active = true;
    endpoints
      .health()
      .then((h) => {
        if (active) {
          setServerHealth({
            online: h.status === "ok",
            envMode: h.env_mode,
            dialect: h.database_dialect,
          });
        }
      })
      .catch(() => {
        if (active) setServerHealth({ online: false });
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSelectRole = (role: RolePreset) => {
    setSelectedRole(role.id);
    setUsername(role.username);
    setPassword(role.password);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid username or password");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedPreset = PRESET_ROLES.find((r) => r.id === selectedRole);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <header className="h-14 px-6 lg:px-10 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img src="/zorqil-mark.png" alt="Zorqil" className="w-7 h-7 object-contain" />
          <span className="font-bold tracking-tight text-base font-display text-slate-900 dark:text-white">
            ZORQIL
          </span>
          <span className="text-xs text-slate-400 dark:text-slate-500 hidden sm:inline">
            / Store Inventory &amp; POS Console
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-600 dark:text-slate-300">
            <span
              className={`w-2 h-2 rounded-full ${
                serverHealth.online ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            <span className="font-medium">
              {serverHealth.online ? "API Connected" : "Checking API"}
            </span>
            {serverHealth.dialect && (
              <span className="hidden sm:inline font-mono text-[11px] text-slate-400">
                · {serverHealth.dialect}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors"
            title="Toggle theme"
            aria-label="Toggle theme"
          >
            {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Sign-In Workspace */}
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="h-10 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center">
                <img
                  src="/zorqil-full-card.png"
                  alt="Zorqil"
                  className="h-6 w-auto object-contain"
                />
              </div>
              <div>
                <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white font-display">
                  Sign in to Zorqil
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Retail Inventory, RFID Encoding &amp; POS
                </p>
              </div>
            </div>
          </div>

          {serverHealth.envMode !== "production" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Quick role fill (prototype)</span>
                <span className="font-mono">{serverHealth.envMode || "prototype"}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {PRESET_ROLES.map((r) => {
                  const Icon = r.icon;
                  const active = selectedRole === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => handleSelectRole(r)}
                      className={`flex flex-col items-start p-2.5 rounded-lg border text-left transition-colors ${
                        active
                          ? "border-slate-900 bg-slate-900 text-white dark:border-blue-500 dark:bg-blue-600"
                          : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 mb-1.5 opacity-90" />
                      <span className="text-xs font-semibold leading-tight">{r.roleName}</span>
                    </button>
                  );
                })}
              </div>
              {selectedPreset && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedPreset.scope}
                </p>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full pl-9 pr-9 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>{submitting ? "Signing in..." : "Sign in"}</span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
