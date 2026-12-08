import React, { useEffect, useRef } from "react";

interface TagNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  label: string;
  epc: string;
  category: "apparel" | "fixture" | "antenna";
  rssi: number;
  pulsePhase: number;
  lastPing: number;
}

interface RfidRadarCanvasProps {
  theme: "light" | "dark";
}

const SAMPLE_TAGS = [
  { label: "Oxford Shirt Blue M", epc: "E280-11A4", category: "apparel" as const },
  { label: "Denim Jeans 32/30", epc: "E280-4D88", category: "apparel" as const },
  { label: "Chino Pants Navy", epc: "E280-92B1", category: "apparel" as const },
  { label: "Linen Summer Dress", epc: "E280-33F2", category: "apparel" as const },
  { label: "Formal Blazer 40R", epc: "E280-71E5", category: "apparel" as const },
  { label: "Cotton Polo Black L", epc: "E280-55C0", category: "apparel" as const },
  { label: "Merino Wool Sweater", epc: "E280-8819", category: "apparel" as const },
  { label: "Silk Floral Scarf", epc: "E280-22D7", category: "apparel" as const },
  { label: "Cargo Shorts Khaki", epc: "E280-60A3", category: "apparel" as const },
  { label: "Bomber Jacket Olive", epc: "E280-77B4", category: "apparel" as const },
  { label: "Rack G1-Display", epc: "RACK-01-A", category: "fixture" as const },
  { label: "Fitting Room 2", epc: "ZONE-FIT-02", category: "fixture" as const },
  { label: "POS Checkout #1", epc: "POS-TERM-01", category: "fixture" as const },
  { label: "Warehouse Staging", epc: "WH-STAGE-B", category: "fixture" as const },
];

export const RfidRadarCanvas: React.FC<RfidRadarCanvasProps> = ({ theme }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationFrameId: number;
    let width = (canvas.width = canvas.parentElement?.clientWidth || window.innerWidth);
    let height = (canvas.height = canvas.parentElement?.clientHeight || window.innerHeight);

    const isDark = theme === "dark";

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = canvas.parentElement?.clientWidth || window.innerWidth;
      height = canvas.height = canvas.parentElement?.clientHeight || window.innerHeight;
    };
    window.addEventListener("resize", handleResize);

    // Mouse coordinates for interactive repulsion / waves
    const mouse = { x: -1000, y: -1000, radius: 140, isDown: false };
    const onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
    };
    const onMouseLeave = () => {
      mouse.x = -1000;
      mouse.y = -1000;
    };

    // User click triggers an expansive ping ripple
    const pulses: Array<{ x: number; y: number; r: number; maxR: number; alpha: number }> = [];
    const onCanvasClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      pulses.push({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        r: 10,
        maxR: 320,
        alpha: 0.9,
      });
    };

    window.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("mouseleave", onMouseLeave);
    canvas.addEventListener("click", onCanvasClick);

    // Initialize nodes
    const nodeCount = Math.min(22, Math.floor((width * height) / 45000));
    const nodes: TagNode[] = [];
    for (let i = 0; i < Math.max(12, nodeCount); i++) {
      const sample = SAMPLE_TAGS[i % SAMPLE_TAGS.length];
      nodes.push({
        x: Math.random() * (width - 100) + 50,
        y: Math.random() * (height - 100) + 50,
        vx: (Math.random() - 0.5) * 0.45,
        vy: (Math.random() - 0.5) * 0.45,
        label: sample.label,
        epc: sample.epc,
        category: sample.category,
        rssi: -Math.floor(Math.random() * 30 + 40),
        pulsePhase: Math.random() * Math.PI * 2,
        lastPing: Date.now() + Math.random() * 2000,
      });
    }

    // Antenna reader hub in upper left or center
    const antenna = {
      x: width * 0.28,
      y: height * 0.48,
      angle: 0,
      range: Math.min(width, height) * 0.85,
    };

    let tick = 0;

    const render = () => {
      tick++;
      ctx.clearRect(0, 0, width, height);

      // 1. Subtle Background Grid
      const gridSize = 48;
      ctx.strokeStyle = isDark ? "rgba(30, 41, 59, 0.4)" : "rgba(226, 232, 240, 0.6)";
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (let x = 0; x < width; x += gridSize) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = 0; y < height; y += gridSize) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      // 2. Central UHF RFID Antenna Radar Sweep
      antenna.angle += 0.012;
      const antX = width > 1024 ? width * 0.35 : width * 0.5;
      const antY = height * 0.5;

      // Radar rings
      const ringRadii = [80, 160, 260, 380, 520];
      ringRadii.forEach((r, idx) => {
        ctx.beginPath();
        ctx.arc(antX, antY, r, 0, Math.PI * 2);
        ctx.strokeStyle = isDark
          ? `rgba(59, 130, 246, ${0.12 - idx * 0.018})`
          : `rgba(37, 99, 235, ${0.1 - idx * 0.015})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      });

      // Rotating radar beam
      const gradientSweep = ctx.createConicGradient(antenna.angle, antX, antY);
      gradientSweep.addColorStop(0, isDark ? "rgba(56, 189, 248, 0.14)" : "rgba(37, 99, 235, 0.12)");
      gradientSweep.addColorStop(0.12, isDark ? "rgba(99, 102, 241, 0.04)" : "rgba(79, 70, 229, 0.03)");
      gradientSweep.addColorStop(0.25, "rgba(0, 0, 0, 0)");
      gradientSweep.addColorStop(1, "rgba(0, 0, 0, 0)");

      ctx.save();
      ctx.beginPath();
      ctx.arc(antX, antY, Math.min(width, height) * 0.7, 0, Math.PI * 2);
      ctx.fillStyle = gradientSweep;
      ctx.fill();
      ctx.restore();

      // Antenna center icon / pulse
      const antPulse = Math.sin(tick * 0.05) * 4;
      ctx.beginPath();
      ctx.arc(antX, antY, 7 + antPulse, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? "rgba(56, 189, 248, 0.3)" : "rgba(37, 99, 235, 0.2)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(antX, antY, 4, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? "#38bdf8" : "#2563eb";
      ctx.fill();

      // 3. User Click Pulses
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.r += 3.2;
        p.alpha *= 0.965;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.strokeStyle = isDark
          ? `rgba(56, 189, 248, ${p.alpha * 0.7})`
          : `rgba(37, 99, 235, ${p.alpha * 0.6})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        if (p.alpha < 0.03 || p.r > p.maxR) {
          pulses.splice(i, 1);
        }
      }

      // 4. Update & Draw Tag Nodes
      const now = Date.now();
      nodes.forEach((node, i) => {
        // Physics update
        node.x += node.vx;
        node.y += node.vy;

        // Bounce on boundaries
        if (node.x < 30) {
          node.x = 30;
          node.vx *= -1;
        } else if (node.x > width - 30) {
          node.x = width - 30;
          node.vx *= -1;
        }
        if (node.y < 30) {
          node.y = 30;
          node.vy *= -1;
        } else if (node.y > height - 30) {
          node.y = height - 30;
          node.vy *= -1;
        }

        // Mouse repulsion / hover influence
        const dx = node.x - mouse.x;
        const dy = node.y - mouse.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < mouse.radius && dist > 1) {
          const force = (1 - dist / mouse.radius) * 0.9;
          node.x += (dx / dist) * force * 3;
          node.y += (dy / dist) * force * 3;
        }

        // Connection lines between close tags
        for (let j = i + 1; j < nodes.length; j++) {
          const n2 = nodes[j];
          const ndx = node.x - n2.x;
          const ndy = node.y - n2.y;
          const nDist = Math.sqrt(ndx * ndx + ndy * ndy);
          if (nDist < 125) {
            const alpha = (1 - nDist / 125) * (isDark ? 0.22 : 0.16);
            ctx.beginPath();
            ctx.moveTo(node.x, node.y);
            ctx.lineTo(n2.x, n2.y);
            ctx.strokeStyle = isDark ? `rgba(147, 197, 253, ${alpha})` : `rgba(59, 130, 246, ${alpha})`;
            ctx.lineWidth = 0.9;
            ctx.stroke();
          }
        }

        // Line to antenna if within range
        const antDist = Math.sqrt((node.x - antX) ** 2 + (node.y - antY) ** 2);
        if (antDist < 300) {
          const antLineAlpha = (1 - antDist / 300) * (isDark ? 0.18 : 0.12);
          ctx.beginPath();
          ctx.moveTo(node.x, node.y);
          ctx.lineTo(antX, antY);
          ctx.strokeStyle = isDark ? `rgba(56, 189, 248, ${antLineAlpha})` : `rgba(37, 99, 235, ${antLineAlpha})`;
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }

        // Node pulse
        const isFixture = node.category === "fixture";
        const baseColor = isFixture
          ? isDark ? "#10b981" : "#059669" // emerald
          : isDark ? "#38bdf8" : "#2563eb"; // cyan/blue

        const pulseSize = Math.sin(tick * 0.04 + node.pulsePhase) * 2;

        // Outer glow halo
        ctx.beginPath();
        ctx.arc(node.x, node.y, 8 + pulseSize, 0, Math.PI * 2);
        ctx.fillStyle = isFixture
          ? isDark ? "rgba(16, 185, 129, 0.18)" : "rgba(5, 150, 105, 0.12)"
          : isDark ? "rgba(56, 189, 248, 0.18)" : "rgba(37, 99, 235, 0.12)";
        ctx.fill();

        // Core dot
        ctx.beginPath();
        ctx.arc(node.x, node.y, isFixture ? 3.8 : 3.2, 0, Math.PI * 2);
        ctx.fillStyle = baseColor;
        ctx.fill();

        // Micro-tag label badge (drawn for half the tags to keep view crisp)
        if (i % 2 === 0) {
          ctx.font = '9px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillStyle = isDark ? "rgba(203, 213, 225, 0.85)" : "rgba(51, 65, 85, 0.85)";
          ctx.fillText(node.epc, node.x + 9, node.y + 3);

          ctx.font = '9px Inter, sans-serif';
          ctx.fillStyle = isDark ? "rgba(148, 163, 184, 0.65)" : "rgba(100, 116, 139, 0.65)";
          ctx.fillText(node.label, node.x + 9, node.y + 13);
        }
      });

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("mouseleave", onMouseLeave);
      canvas.removeEventListener("click", onCanvasClick);
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 pointer-events-auto cursor-crosshair w-full h-full"
      style={{ touchAction: "none" }}
    />
  );
};
