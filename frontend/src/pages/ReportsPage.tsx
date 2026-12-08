import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  FileSpreadsheet,
  FileJson,
  Printer,
  FileDown,
  Search,
  Building2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Eye,
  X,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { endpoints } from "../api/endpoints";
import type { ReportPreview } from "../types/inventra";

type ReportType = "gst_sales" | "hsn_summary" | "stock_audit";

type GstSalesKpis = {
  kind: "gst_sales";
  count: number;
  qty: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  gross: number;
};

type HsnSummaryKpis = {
  kind: "hsn_summary";
  categories: number;
  qty: number;
  taxable: number;
  totalTax: number;
  gross: number;
};

type StockAuditKpis = {
  kind: "stock_audit";
  skus: number;
  bookQty: number;
  rfidQty: number;
  variance: number;
  costVal: number;
  mrpVal: number;
};

type KpiState = GstSalesKpis | HsnSummaryKpis | StockAuditKpis | null;

const REPORT_TABS: Array<{ id: ReportType; label: string; desc: string }> = [
  {
    id: "gst_sales",
    label: "GST Sales & Tax Register",
    desc: "Itemized outward supplies, customer details, HSN codes, and CGST/SGST/IGST breakdown.",
  },
  {
    id: "hsn_summary",
    label: "GSTR-1 Table 12 HSN Summary",
    desc: "Aggregated HSN-wise tariff schedules, total volumes, and cumulative statutory tax liabilities.",
  },
  {
    id: "stock_audit",
    label: "Statutory Stock & RFID Audit",
    desc: "Book stock vs real-time physical RFID scan reconciliation with unit-level cost & MRP valuations.",
  },
];

export const ReportsPage: React.FC = () => {
  const [reportType, setReportType] = useState<ReportType>("gst_sales");
  const [includeSimulated, setIncludeSimulated] = useState(false);
  const [preview, setPreview] = useState<ReportPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState<"pdf" | "xlsx" | "csv" | "json" | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [showPrintModal, setShowPrintModal] = useState(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await endpoints.reportPreview(reportType, includeSimulated);
      setPreview(res);
      setPage(1);
    } catch (err) {
      console.error("Failed to load report preview:", err);
    } finally {
      setLoading(false);
    }
  }, [reportType, includeSimulated]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  // Export Handlers
  const handleDownloadPdf = async () => {
    setDownloading("pdf");
    try {
      await endpoints.downloadReportPdf(reportType, includeSimulated);
    } catch (err) {
      console.error("Failed to download PDF report:", err);
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadXlsx = async () => {
    setDownloading("xlsx");
    try {
      await endpoints.downloadReportXlsx(includeSimulated);
    } catch (err) {
      console.error("Failed to download XLSX report:", err);
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadCsv = async () => {
    setDownloading("csv");
    try {
      await endpoints.downloadReportCsv(reportType, includeSimulated);
    } catch (err) {
      console.error("Failed to download CSV report:", err);
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadGstr1Json = async () => {
    setDownloading("json");
    try {
      await endpoints.downloadReportGstr1Json(includeSimulated);
    } catch (err) {
      console.error("Failed to download GSTR-1 JSON:", err);
    } finally {
      setDownloading(null);
    }
  };

  // Filtered rows based on search
  const filteredRows = useMemo(() => {
    if (!preview || !preview.rows) return [];
    if (!searchQuery.trim()) return preview.rows;
    const q = searchQuery.toLowerCase().trim();
    return preview.rows.filter((row) =>
      Object.values(row).some((val) =>
        val !== null && val !== undefined && String(val).toLowerCase().includes(q)
      )
    );
  }, [preview, searchQuery]);

  // Pagination slice
  const paginatedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));

  // Executive KPI summary calculations
  const kpis: KpiState = useMemo(() => {
    if (!preview || !preview.rows) return null;
    const rows = preview.rows;

    if (reportType === "gst_sales") {
      let taxable = 0;
      let cgst = 0;
      let sgst = 0;
      let igst = 0;
      let gross = 0;
      let qty = 0;
      for (const r of rows) {
        taxable += Number(r.taxable_value_inr || 0);
        cgst += Number(r.cgst_inr || 0);
        sgst += Number(r.sgst_inr || 0);
        igst += Number(r.igst_inr || 0);
        gross += Number(r.total_invoice_inr || 0);
        qty += Number(r.qty || 1);
      }
      return {
        kind: "gst_sales",
        count: rows.length,
        qty,
        taxable,
        cgst,
        sgst,
        igst,
        totalTax: cgst + sgst + igst,
        gross,
      };
    }

    if (reportType === "hsn_summary") {
      let qty = 0;
      let taxable = 0;
      let cgst = 0;
      let sgst = 0;
      let igst = 0;
      let gross = 0;
      for (const r of rows) {
        qty += Number(r.total_qty || 0);
        taxable += Number(r.taxable_value_inr || 0);
        cgst += Number(r.cgst_inr || 0);
        sgst += Number(r.sgst_inr || 0);
        igst += Number(r.igst_inr || 0);
        gross += Number(r.total_value_inr || 0);
      }
      return {
        kind: "hsn_summary",
        categories: rows.length,
        qty,
        taxable,
        totalTax: cgst + sgst + igst,
        gross,
      };
    }

    // stock_audit
    let bookQty = 0;
    let rfidQty = 0;
    let variance = 0;
    let costVal = 0;
    let mrpVal = 0;
    for (const r of rows) {
      bookQty += Number(r.closing_book_qty || 0);
      rfidQty += Number(r.physical_rfid_qty || 0);
      variance += Number(r.variance_qty || 0);
      costVal += Number(r.closing_cost_valuation_inr || 0);
      mrpVal += Number(r.closing_mrp_valuation_inr || 0);
    }
    return {
      kind: "stock_audit",
      skus: rows.length,
      bookQty,
      rfidQty,
      variance,
      costVal,
      mrpVal,
    };
  }, [preview, reportType]);

  const rawColumns = preview && preview.rows.length > 0 ? Object.keys(preview.rows[0]) : [];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5 no-print">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white font-display">
            Compliance &amp; Audit Reports
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Rule 46 CGST · Store: <span className="font-semibold text-slate-700 dark:text-slate-300">{preview?.store_name || "Zorqil Flagship"}</span> · GSTIN:{" "}
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{preview?.store_gstin || "29ABCDE1234F1Z5"}</span> · State:{" "}
            <span className="font-medium text-slate-700 dark:text-slate-300">{preview?.store_state || "Karnataka (29)"}</span>
          </p>
        </div>

        {/* Action Export Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleDownloadPdf}
            disabled={!!downloading || loading}
            title="Download formatted A4 Statutory Audit Report PDF"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition disabled:opacity-50"
          >
            {downloading === "pdf" ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>Export PDF</span>
          </button>

          <button
            onClick={handleDownloadXlsx}
            disabled={!!downloading || loading}
            title="Download multi-sheet audit workbook in Excel format"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition disabled:opacity-50"
          >
            {downloading === "xlsx" ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            )}
            <span>Excel (.xlsx)</span>
          </button>

          <button
            onClick={handleDownloadCsv}
            disabled={!!downloading || loading}
            title="Download raw tabular CSV data"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition disabled:opacity-50"
          >
            {downloading === "csv" ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>CSV</span>
          </button>

          <button
            onClick={handleDownloadGstr1Json}
            disabled={!!downloading || loading}
            title="Export GSTR-1 JSON payload structured for GST Portal direct upload"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition disabled:opacity-50"
          >
            {downloading === "json" ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileJson className="w-3.5 h-3.5" />
            )}
            <span>GSTR-1 JSON</span>
          </button>

          <button
            onClick={() => setShowPrintModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / A4 View</span>
          </button>
        </div>
      </div>

      {/* Tabs & Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        {/* Report Category Navigation */}
        <div className="flex flex-wrap gap-1.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl">
          {REPORT_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setReportType(t.id);
                setSearchQuery("");
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
                reportType === t.id
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm border border-slate-200/80 dark:border-slate-700"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Search & Simulation Toggle */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[240px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search invoices, SKUs, HSN..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <label
            title="When unchecked, filters out all synthetic simulator records to generate legal, tax-compliant filings."
            className={`inline-flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg border cursor-pointer select-none transition ${
              includeSimulated
                ? "bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200"
                : "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
            }`}
          >
            <input
              type="checkbox"
              checked={includeSimulated}
              onChange={(e) => setIncludeSimulated(e.target.checked)}
              className="rounded text-brand-600 focus:ring-0"
            />
            <span className="font-medium">
              {includeSimulated ? "Simulation Included" : "Statutory Clean (Real Only)"}
            </span>
          </label>

          <button
            onClick={() => void loadReport()}
            disabled={loading}
            title="Reload report data from database"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Report Description Note */}
      <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between no-print">
        <span>{REPORT_TABS.find((t) => t.id === reportType)?.desc}</span>
        <span className="text-[11px] font-mono text-slate-500">
          {filteredRows.length} {filteredRows.length === 1 ? "entry" : "entries"} found
        </span>
      </div>

      {/* Executive Summary Metric Cards */}
      {kpis && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 no-print">
          {kpis.kind === "gst_sales" && (
            <>
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Total Items / Rows
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  {kpis.count}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">{kpis.qty} total apparel units</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Taxable Turnover
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  ₹{kpis.taxable.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Excludes GST component</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Central GST (CGST)
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  ₹{kpis.cgst.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Intra-state central share</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  State GST (SGST)
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  ₹{kpis.sgst.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">State tax share</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Integrated GST (IGST)
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  ₹{kpis.igst.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Inter-state sales</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Net Invoiced Turnover
                </p>
                <p className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1">
                  ₹{kpis.gross.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Gross revenue realized</p>
              </div>
            </>
          )}

          {kpis.kind === "hsn_summary" && (
            <>
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  HSN Tariff Codes
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  {kpis.categories}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Apparel classifications</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Total Volume
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  {kpis.qty} <span className="text-xs text-slate-500">PCS</span>
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Standard UQC units</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 col-span-2">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Total Taxable Base
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  ₹{kpis.taxable.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">GSTR-1 Table 12 Column 6</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Total Output GST
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  ₹{kpis.totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Cumulative taxes</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Gross Supply Value
                </p>
                <p className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1">
                  ₹{kpis.gross.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Includes taxes</p>
              </div>
            </>
          )}

          {kpis.kind === "stock_audit" && (
            <>
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  SKUs Audited
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  {kpis.skus}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Active product lines</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Book Closing Stock
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  {kpis.bookQty} <span className="text-xs text-slate-500">Units</span>
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">ERP / Ledger recorded</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Physical Scanned (RFID)
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  {kpis.rfidQty} <span className="text-xs text-slate-500">Units</span>
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Verified on floor</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Audit Variance
                </p>
                <p
                  className={`text-xl font-bold font-mono mt-1 ${
                    kpis.variance < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {kpis.variance > 0 ? `+${kpis.variance}` : kpis.variance} Units
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Physical minus Book</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Valuation at Cost
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  ₹{kpis.costVal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">Statutory inventory asset</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                  Valuation at MRP
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                  ₹{kpis.mrpVal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">Max retail potential</p>
              </div>
            </>
          )}
        </div>
      )}

      {/* Main Tabular Data Grid */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
        {/* Table Top Toolbar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-950/40">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {preview?.title || REPORT_TABS.find((t) => t.id === reportType)?.label}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Showing page {page} of {totalPages} ({filteredRows.length} total records)
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500">
              Tax Period: <span className="font-semibold text-slate-700 dark:text-slate-300">FY 2026-27 (MTD)</span>
            </span>
          </div>
        </div>

        {/* Responsive Table */}
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-300 sticky top-0 z-10">
              <tr>
                {rawColumns.map((col) => (
                  <th
                    key={col}
                    className="px-3.5 py-3 text-left font-semibold uppercase tracking-wider text-[11px] whitespace-nowrap"
                  >
                    {col.replaceAll("_", " ")}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 bg-white dark:bg-slate-900">
              {loading ? (
                <tr>
                  <td colSpan={Math.max(1, rawColumns.length)} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-brand-500" />
                    Loading verified audit ledger records...
                  </td>
                </tr>
              ) : paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, rawColumns.length)} className="py-12 text-center text-slate-400">
                    No records match the active search filter.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row, idx) => (
                  <tr
                    key={idx}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    {rawColumns.map((col) => {
                      const val = row[col];
                      const isNumber =
                        typeof val === "number" ||
                        (typeof val === "string" && !isNaN(Number(val)) && col.includes("inr"));

                      // Styling rules
                      const isInvoice = col === "invoice_id";
                      const isEpc = col === "epc";
                      const isSku = col === "sku";
                      const isVariance = col === "variance_qty";
                      const isSim = col === "is_simulated";
                      const isPay = col === "payment_method";

                      return (
                        <td
                          key={col}
                          className={`px-3.5 py-2.5 whitespace-nowrap ${
                            isNumber ? "font-mono text-right" : ""
                          }`}
                        >
                          {isInvoice ? (
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                              {String(val)}
                            </span>
                          ) : isVariance ? (
                            <span
                              className={`font-mono font-bold px-2 py-0.5 rounded-full text-[11px] ${
                                Number(val) < 0
                                  ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                  : Number(val) > 0
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                              }`}
                            >
                              {Number(val) > 0 ? `+${String(val)}` : String(val)}
                            </span>
                          ) : isSim ? (
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                val
                                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                  : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                              }`}
                            >
                              {val ? "Simulated" : "Real / Statutory"}
                            </span>
                          ) : isPay ? (
                            <span className="font-medium text-slate-700 dark:text-slate-300 uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                              {String(val)}
                            </span>
                          ) : isEpc || isSku ? (
                            <span className="font-mono text-slate-600 dark:text-slate-400">
                              {String(val ?? "-")}
                            </span>
                          ) : typeof val === "number" && col.includes("inr") ? (
                            `₹${val.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                          ) : (
                            String(val ?? "-")
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 bg-slate-50/40 dark:bg-slate-950/40 no-print">
          <div>
            Showing {(page - 1) * pageSize + 1} to{" "}
            {Math.min(page * pageSize, filteredRows.length)} of {filteredRows.length} entries
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-800 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
              {page} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-800 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Print / A4 Inspection Modal */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Printer className="w-4 h-4 text-brand-600" />
                  Statutory A4 Print Inspection Preview
                </h3>
                <p className="text-xs text-slate-500">
                  Ready for direct physical printer output or browser PDF export.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-sm"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Now
                </button>
                <button
                  onClick={() => setShowPrintModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Printable Paper Canvas (Emulates A4 sheet) */}
            <div className="flex-1 overflow-y-auto p-6 bg-slate-100 dark:bg-slate-950/60 flex justify-center">
              <div className="bg-white text-slate-900 border border-slate-300 shadow-lg p-8 max-w-4xl w-full text-xs space-y-4 rounded font-sans print-sheet">
                {/* Formal Header */}
                <div className="border-b-2 border-slate-900 pb-3 flex justify-between items-start">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-brand-700">
                      ZORQIL RETAIL SYSTEMS · GOVERNMENT COMPLIANCE FILING
                    </p>
                    <h2 className="text-xl font-bold tracking-tight text-slate-950 mt-0.5">
                      {preview?.store_name || "Zorqil Flagship Store"}
                    </h2>
                    <p className="text-[11px] text-slate-600">
                      GSTIN: <span className="font-mono font-bold">{preview?.store_gstin}</span> · State:{" "}
                      <b>{preview?.store_state}</b> · Legal Entity: Zorqil Apparel Retail Pvt Ltd
                    </p>
                  </div>
                  <div className="text-right text-[11px] text-slate-600">
                    <p className="font-semibold text-slate-950 uppercase">{preview?.title}</p>
                    <p>Generated: {new Date().toUTCString()}</p>
                    <p>Status: {includeSimulated ? "Diagnostic" : "100% Tax Compliant"}</p>
                  </div>
                </div>

                {/* Table */}
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-300 text-[10px]">
                    <thead className="bg-slate-900 text-white">
                      <tr>
                        {rawColumns.map((c) => (
                          <th key={c} className="px-2 py-1.5 text-left font-semibold uppercase">
                            {c.replaceAll("_", " ")}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredRows.slice(0, 40).map((r, i) => (
                        <tr key={i} className={i % 2 === 0 ? "bg-slate-50/50" : ""}>
                          {rawColumns.map((c) => (
                            <td key={c} className="px-2 py-1 whitespace-nowrap font-mono text-[9.5px]">
                              {String(r[c] ?? "-")}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filteredRows.length > 40 && (
                    <p className="text-[10px] text-center text-slate-500 py-2 italic">
                      Truncated in preview — download complete PDF for all {filteredRows.length} pages.
                    </p>
                  )}
                </div>

                {/* Statutory Signatures */}
                <div className="pt-8 border-t border-slate-300 grid grid-cols-3 gap-6 text-[10px] text-slate-600">
                  <div>
                    <p className="font-semibold text-slate-900">PREPARED BY:</p>
                    <p className="mt-4 border-t border-slate-400 pt-1">Automated Audit Engine</p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900">INTERNAL TAX AUDITOR:</p>
                    <p className="mt-4 border-t border-slate-400 pt-1">Authorized Signature & Seal</p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900">STORE GENERAL MANAGER:</p>
                    <p className="mt-4 border-t border-slate-400 pt-1">Sign & Official Date</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
