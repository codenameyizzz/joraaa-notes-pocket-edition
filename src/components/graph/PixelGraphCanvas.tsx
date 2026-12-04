import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GraphData, GraphNodeData, TagCount } from '../../../shared/types';
import { PixelIcon } from '../icons/PixelIcon';

interface PixelGraphCanvasProps {
  graph: GraphData;
  tags: TagCount[];
  activePath: string | null;
  onSelectNode: (node: GraphNodeData) => void;
}

interface SimNode extends GraphNodeData {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
}

const LCD_0 = '#C5CCA8';
const LCD_1 = '#8E9B72';
const LCD_2 = '#4C5941';
const LCD_3 = '#1E281C';
const ACCENT = '#E05A2B';
const ACCENT_HI = '#F4855D';

function snap2(v: number): number {
  return Math.round(v / 2) * 2;
}

// Integer Bresenham line plotter on a strict 2px logical pixel grid (ZERO anti-aliasing / ZERO mixels)
function drawPixelLine(
  ctx: CanvasRenderingContext2D,
  x0Raw: number,
  y0Raw: number,
  x1Raw: number,
  y1Raw: number,
  color: string,
  dashed = false
) {
  let x0 = Math.round(x0Raw / 2);
  let y0 = Math.round(y0Raw / 2);
  const x1 = Math.round(x1Raw / 2);
  const y1 = Math.round(y1Raw / 2);

  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let step = 0;

  ctx.fillStyle = color;
  while (true) {
    if (!dashed || (step % 4) < 2) {
      ctx.fillRect(x0 * 2, y0 * 2, 2, 2);
    }
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
    step++;
    if (step > 2000) break;
  }
}

export const PixelGraphCanvas: React.FC<PixelGraphCanvasProps> = ({
  graph,
  tags,
  activePath,
  onSelectNode,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showOrphans, setShowOrphans] = useState(true);
  const [tagFilter, setTagFilter] = useState<string>('');
  const [hoveredNode, setHoveredNode] = useState<GraphNodeData | null>(null);
  const [zoom, setZoom] = useState(1);

  const simNodesRef = useRef<SimNode[]>([]);
  const cameraRef = useRef({ panX: 0, panY: 0, zoom: 1 });
  const dragRef = useRef<{
    kind: 'none' | 'pan' | 'node';
    nodeId?: string;
    startX: number;
    startY: number;
    moved: boolean;
  }>({ kind: 'none', startX: 0, startY: 0, moved: false });
  const hoveredIdRef = useRef<string | null>(null);

  const filtered = useMemo(() => {
    const allowedNodes = graph.nodes.filter((n) => {
      if (!showOrphans && n.degree === 0) return false;
      if (tagFilter && !n.tags.includes(tagFilter)) return false;
      return true;
    });
    const idSet = new Set(allowedNodes.map((n) => n.id));
    const allowedEdges = graph.edges.filter((e) => idSet.has(e.source) && idSet.has(e.target));
    return { nodes: allowedNodes, edges: allowedEdges };
  }, [graph, showOrphans, tagFilter]);

  useEffect(() => {
    const existingPos = new Map(simNodesRef.current.map((n) => [n.id, { x: n.x, y: n.y }]));
    const count = Math.max(1, filtered.nodes.length);
    simNodesRef.current = filtered.nodes.map((n, idx) => {
      const prev = existingPos.get(n.id);
      const angle = (idx / count) * Math.PI * 2;
      const radius = Math.min(180, 60 + count * 12);
      return {
        ...n,
        x: prev ? prev.x : Math.cos(angle) * radius,
        y: prev ? prev.y : Math.sin(angle) * radius,
        vx: 0,
        vy: 0,
        size: n.degree >= 4 ? 20 : n.degree >= 2 ? 16 : 12,
      };
    });
  }, [filtered]);

  useEffect(() => {
    cameraRef.current.zoom = zoom;
  }, [zoom]);

  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (canvas && wrap) {
        const w = Math.floor(wrap.clientWidth / 2) * 2;
        const h = Math.floor(wrap.clientHeight / 2) * 2;
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }

        const nodes = simNodesRef.current;
        const nodeMap = new Map(nodes.map((n) => [n.id, n]));

        // Physics simulation step (generous spacing so Silkscreen pixel labels never overlap)
        const repulsion = 14000;
        const springLen = 176;
        const springK = 0.016;
        const centerK = 0.006;

        for (let i = 0; i < nodes.length; i++) {
          const a = nodes[i];
          if (dragRef.current.kind === 'node' && dragRef.current.nodeId === a.id) continue;

          // Center gravity
          a.vx += -a.x * centerK;
          a.vy += -a.y * centerK;

          for (let j = i + 1; j < nodes.length; j++) {
            const b = nodes[j];
            let dx = a.x - b.x;
            let dy = a.y - b.y;
            let distSq = dx * dx + dy * dy;
            if (distSq < 16) {
              dx = 4;
              dy = 4;
              distSq = 32;
            }
            const dist = Math.sqrt(distSq);
            const force = repulsion / distSq;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            a.vx += fx;
            a.vy += fy;
            if (!(dragRef.current.kind === 'node' && dragRef.current.nodeId === b.id)) {
              b.vx -= fx;
              b.vy -= fy;
            }
          }
        }

        for (const edge of filtered.edges) {
          const a = nodeMap.get(edge.source);
          const b = nodeMap.get(edge.target);
          if (!a || !b) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
          const delta = dist - springLen;
          const fx = (dx / dist) * delta * springK;
          const fy = (dy / dist) * delta * springK;
          if (!(dragRef.current.kind === 'node' && dragRef.current.nodeId === a.id)) {
            a.vx += fx;
            a.vy += fy;
          }
          if (!(dragRef.current.kind === 'node' && dragRef.current.nodeId === b.id)) {
            b.vx -= fx;
            b.vy -= fy;
          }
        }

        for (const n of nodes) {
          if (dragRef.current.kind === 'node' && dragRef.current.nodeId === n.id) {
            n.vx = 0;
            n.vy = 0;
            continue;
          }
          n.vx *= 0.84;
          n.vy *= 0.84;
          n.x += Math.max(-14, Math.min(14, n.vx));
          n.y += Math.max(-14, Math.min(14, n.vy));
        }

        // Render 4-Tone Olive LCD Canvas
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = false;
          ctx.fillStyle = LCD_0;
          ctx.fillRect(0, 0, w, h);

          // Dot-matrix LCD grid (strict 2x2px dots every 16px)
          const cam = cameraRef.current;
          const cx = w / 2 + cam.panX;
          const cy = h / 2 + cam.panY;
          const gridStep = 16;
          const offX = ((snap2(cx) % gridStep) + gridStep) % gridStep;
          const offY = ((snap2(cy) % gridStep) + gridStep) % gridStep;
          ctx.fillStyle = LCD_1;
          for (let gx = offX; gx < w; gx += gridStep) {
            for (let gy = offY; gy < h; gy += gridStep) {
              ctx.fillRect(gx, gy, 2, 2);
            }
          }

          const toScreen = (wx: number, wy: number) => ({
            sx: snap2(cx + wx * cam.zoom),
            sy: snap2(cy + wy * cam.zoom),
          });

          const focusId = hoveredIdRef.current || activePath;
          const neighborIds = new Set<string>();
          if (focusId) {
            for (const e of filtered.edges) {
              if (e.source === focusId) neighborIds.add(e.target);
              if (e.target === focusId) neighborIds.add(e.source);
            }
          }

          // Draw pixel Bresenham edges
          for (const e of filtered.edges) {
            const a = nodeMap.get(e.source);
            const b = nodeMap.get(e.target);
            if (!a || !b) continue;
            const pa = toScreen(a.x, a.y);
            const pb = toScreen(b.x, b.y);
            const highlighted = focusId && (e.source === focusId || e.target === focusId);
            drawPixelLine(
              ctx,
              pa.sx,
              pa.sy,
              pb.sx,
              pb.sy,
              highlighted ? ACCENT : LCD_2,
              a.unresolved || b.unresolved
            );
          }

          // Draw pixel nodes & crisp labels
          ctx.font = '10px "Silkscreen", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';

          for (const n of nodes) {
            const { sx, sy } = toScreen(n.x, n.y);
            const sz = n.size;
            const half = sz / 2;
            const isSelected = n.id === activePath;
            const isHovered = n.id === hoveredIdRef.current;
            const isNeighbor = neighborIds.has(n.id);

            // Outer pixel square
            if (isSelected || isHovered) {
              ctx.fillStyle = LCD_3;
              ctx.fillRect(sx - half - 2, sy - half - 2, sz + 4, sz + 4);
              ctx.fillStyle = ACCENT;
              ctx.fillRect(sx - half, sy - half, sz, sz);
              ctx.fillStyle = ACCENT_HI;
              ctx.fillRect(sx - half + 2, sy - half + 2, 2, 2);
            } else if (n.unresolved) {
              ctx.fillStyle = LCD_0;
              ctx.fillRect(sx - half, sy - half, sz, sz);
              ctx.fillStyle = LCD_2;
              // Crisp pixel frame for unresolved target
              ctx.fillRect(sx - half, sy - half, sz, 2);
              ctx.fillRect(sx - half, sy + half - 2, sz, 2);
              ctx.fillRect(sx - half, sy - half, 2, sz);
              ctx.fillRect(sx + half - 2, sy - half, 2, sz);
            } else {
              ctx.fillStyle = LCD_3;
              ctx.fillRect(sx - half, sy - half, sz, sz);
              ctx.fillStyle = isNeighbor ? ACCENT : LCD_0;
              ctx.fillRect(sx - half + 2, sy - half + 2, sz - 4, sz - 4);
              ctx.fillStyle = isNeighbor ? LCD_3 : LCD_2;
              ctx.fillRect(sx - 2, sy - 2, 4, 4);
            }

            // Label plate
            const text = n.label.toUpperCase().slice(0, 20);
            const metrics = ctx.measureText(text);
            const textW = Math.ceil((metrics.width + 8) / 2) * 2;
            const labelY = sy + half + 4;
            ctx.fillStyle = isHovered || isSelected ? LCD_3 : LCD_0;
            ctx.fillRect(snap2(sx - textW / 2), labelY, textW, 14);
            ctx.fillStyle = isHovered || isSelected ? LCD_0 : LCD_3;
            ctx.fillText(text, sx, labelY + 2);
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [filtered, activePath]);

  const hitTestNode = (clientX: number, clientY: number): SimNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const cam = cameraRef.current;
    const cx = canvas.width / 2 + cam.panX;
    const cy = canvas.height / 2 + cam.panY;

    for (let i = simNodesRef.current.length - 1; i >= 0; i--) {
      const n = simNodesRef.current[i];
      const sx = cx + n.x * cam.zoom;
      const sy = cy + n.y * cam.zoom;
      const r = n.size / 2 + 6;
      if (Math.abs(mx - sx) <= r && Math.abs(my - sy) <= r) {
        return n;
      }
    }
    return null;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const hit = hitTestNode(e.clientX, e.clientY);
    if (hit) {
      dragRef.current = { kind: 'node', nodeId: hit.id, startX: e.clientX, startY: e.clientY, moved: false };
    } else {
      dragRef.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, moved: false };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const d = dragRef.current;
    if (d.kind === 'pan') {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) d.moved = true;
      cameraRef.current.panX += dx;
      cameraRef.current.panY += dy;
      d.startX = e.clientX;
      d.startY = e.clientY;
      return;
    }
    if (d.kind === 'node' && d.nodeId) {
      const dx = (e.clientX - d.startX) / cameraRef.current.zoom;
      const dy = (e.clientY - d.startY) / cameraRef.current.zoom;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) d.moved = true;
      const target = simNodesRef.current.find((n) => n.id === d.nodeId);
      if (target) {
        target.x += dx;
        target.y += dy;
      }
      d.startX = e.clientX;
      d.startY = e.clientY;
      return;
    }

    const hit = hitTestNode(e.clientX, e.clientY);
    hoveredIdRef.current = hit ? hit.id : null;
    setHoveredNode(hit);
  };

  const handleMouseUp = () => {
    const d = dragRef.current;
    if (d.kind === 'node' && !d.moved && d.nodeId) {
      const hit = simNodesRef.current.find((n) => n.id === d.nodeId);
      if (hit) onSelectNode(hit);
    }
    dragRef.current = { kind: 'none', startX: 0, startY: 0, moved: false };
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((z) => {
      const next = e.deltaY < 0 ? z + 0.25 : z - 0.25;
      return Math.max(0.5, Math.min(2.5, next));
    });
  };

  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--lcd-bezel)',
        padding: '8px',
        gap: '8px',
      }}
    >
      <div
        className="hw-lcd hw-lcd--textured"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <PixelIcon name="graph" />
          <span>PIXEL KNOWLEDGE GRAPH</span>
          <span className="lcd-sep">|</span>
          <span>{filtered.nodes.length} NODES</span>
          <span>{filtered.edges.length} LINKS</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            style={{
              height: '22px',
              background: 'var(--lcd-0)',
              color: 'var(--lcd-3)',
              border: '2px solid var(--lcd-3)',
              fontFamily: 'var(--font-chrome)',
              fontSize: '10px',
              padding: '0 4px',
            }}
          >
            <option value="">TAG: ALL</option>
            {tags.map((t) => (
              <option key={t.tag} value={t.tag}>
                #{t.tag.toUpperCase()} ({t.count})
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`hw-btn hw-btn--sm ${showOrphans ? 'is-active' : ''}`}
            onClick={() => setShowOrphans((v) => !v)}
          >
            ORPHANS: {showOrphans ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            className="hw-btn hw-btn--sm"
            onClick={() => {
              cameraRef.current.panX = 0;
              cameraRef.current.panY = 0;
              setZoom(1);
            }}
          >
            RESET ({Math.round(zoom * 100)}%)
          </button>
        </div>
      </div>

      <div
        ref={wrapRef}
        style={{
          flex: 1,
          minHeight: 0,
          border: '2px solid var(--shell-ink)',
          position: 'relative',
          overflow: 'hidden',
          cursor: dragRef.current.kind === 'pan' ? 'grabbing' : hoveredNode ? 'pointer' : 'grab',
        }}
      >
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onWheel={handleWheel}
          style={{ display: 'block', width: '100%', height: '100%', imageRendering: 'pixelated' }}
        />
      </div>

      <div
        className="hw-lcd"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '4px 10px',
        }}
      >
        <span>
          {hoveredNode
            ? `${hoveredNode.unresolved ? '[UNRESOLVED] ' : ''}${hoveredNode.label.toUpperCase()} — ${hoveredNode.degree} LINKS (CLICK TO ${hoveredNode.unresolved ? 'CREATE' : 'OPEN'})`
            : 'DRAG CANVAS TO PAN • SCROLL TO ZOOM • DRAG NODE TO REARRANGE • CLICK NODE TO OPEN'}
        </span>
        <span>4-TONE OLIVE MATRIX</span>
      </div>
    </div>
  );
};
