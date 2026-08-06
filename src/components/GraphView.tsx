import { useEffect, useRef, useState, useCallback } from 'react'
import * as d3 from 'd3'
import type { ApiClient } from '../api'

// D3 mutates nodes to add x, y, vx, vy
interface SimNode extends d3.SimulationNodeDatum {
  id: string
  title: string
  chunks: number
}

type SimLink = d3.SimulationLinkDatum<SimNode> & { similarity: number }

interface GraphData {
  nodes: SimNode[]
  edges: Array<{ source: string; target: string; similarity: number }>
}

interface TooltipState {
  x: number
  y: number
  title: string
  chunks: number
}

function nodeRadius(d: SimNode) {
  return Math.max(22, Math.min(44, 18 + (d.chunks ?? 0) * 2))
}

export default function GraphView({ client }: { client: ApiClient }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [threshold, setThreshold] = useState(0.4)
  const [data, setData] = useState<GraphData | null>(null)
  const [loading, setLoading] = useState(false)
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)

  const loadGraph = useCallback(async (t: number) => {
    setLoading(true)
    try {
      const result = await client.graph(t)
      setData({ nodes: result.nodes as SimNode[], edges: result.edges })
    } catch (e) {
      console.error('graph load failed', e)
    } finally {
      setLoading(false)
    }
  }, [client])

  // Re-fetch whenever threshold changes (debounced)
  useEffect(() => {
    const id = setTimeout(() => loadGraph(threshold), 300)
    return () => clearTimeout(id)
  }, [threshold, loadGraph])

  // Render D3 graph whenever data changes
  useEffect(() => {
    if (!data || !svgRef.current) return

    const svgEl = svgRef.current
    const width = svgEl.clientWidth || 900
    const height = svgEl.clientHeight || 600

    const svg = d3.select(svgEl)
    svg.selectAll('*').remove()

    if (data.nodes.length === 0) return

    // Deep-copy so D3 can mutate freely
    const nodes: SimNode[] = data.nodes.map(n => ({ ...n }))
    const links: SimLink[] = data.edges.map(e => ({
      source: e.source,
      target: e.target,
      similarity: e.similarity,
    }))

    // Container group for zoom/pan
    const g = svg.append('g')

    svg.call(
      d3.zoom<SVGSVGElement, unknown>()
        .scaleExtent([0.15, 4])
        .on('zoom', (event) => g.attr('transform', event.transform))
    )

    const simulation = d3.forceSimulation<SimNode>(nodes)
      .force('link', d3.forceLink<SimNode, SimLink>(links)
        .id(d => d.id)
        .strength(d => (d.similarity - 0.3) * 0.9)
        .distance(d => (1 - d.similarity) * 220 + 60)
      )
      .force('charge', d3.forceManyBody<SimNode>().strength(-280))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collision', d3.forceCollide<SimNode>().radius(d => nodeRadius(d) + 12))

    // ── Edges ──
    const link = g.append('g')
      .selectAll<SVGLineElement, SimLink>('line')
      .data(links)
      .join('line')
      .attr('stroke', '#94a3b8')
      .attr('stroke-opacity', d => Math.min(0.9, d.similarity))
      .attr('stroke-width', d => d.similarity * 5)

    // Similarity label on edges
    const linkLabel = g.append('g')
      .selectAll<SVGTextElement, SimLink>('text')
      .data(links)
      .join('text')
      .text(d => d.similarity.toFixed(2))
      .attr('text-anchor', 'middle')
      .attr('font-size', '9px')
      .attr('fill', '#64748b')
      .attr('pointer-events', 'none')

    // ── Nodes ──
    const node = g.append('g')
      .selectAll<SVGGElement, SimNode>('g')
      .data(nodes)
      .join('g')
      .attr('cursor', 'grab')
      .call(
        d3.drag<SVGGElement, SimNode>()
          .on('start', (event, d) => {
            if (!event.active) simulation.alphaTarget(0.3).restart()
            d.fx = d.x; d.fy = d.y
          })
          .on('drag', (event, d) => { d.fx = event.x; d.fy = event.y })
          .on('end', (event, d) => {
            if (!event.active) simulation.alphaTarget(0)
            d.fx = null; d.fy = null
          })
      )
      .on('mouseover', (event: MouseEvent, d) => {
        setTooltip({ x: event.clientX, y: event.clientY, title: d.title, chunks: d.chunks })
      })
      .on('mousemove', (event: MouseEvent) => {
        setTooltip(prev => prev ? { ...prev, x: event.clientX, y: event.clientY } : null)
      })
      .on('mouseout', () => setTooltip(null))

    // Circle
    node.append('circle')
      .attr('r', d => nodeRadius(d))
      .attr('fill', '#3b82f6')
      .attr('fill-opacity', 0.85)
      .attr('stroke', 'white')
      .attr('stroke-width', 2.5)

    // Label (truncated)
    node.append('text')
      .text(d => d.title.length > 18 ? d.title.slice(0, 16) + '…' : d.title)
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('fill', 'white')
      .attr('font-size', '10px')
      .attr('font-weight', '600')
      .attr('pointer-events', 'none')

    // Chunk count badge
    node.append('text')
      .text(d => `${d.chunks}c`)
      .attr('text-anchor', 'middle')
      .attr('dy', d => nodeRadius(d) - 5 + 'px')
      .attr('fill', 'rgba(255,255,255,0.65)')
      .attr('font-size', '8px')
      .attr('pointer-events', 'none')

    // Tick updates
    simulation.on('tick', () => {
      link
        .attr('x1', d => (d.source as SimNode).x ?? 0)
        .attr('y1', d => (d.source as SimNode).y ?? 0)
        .attr('x2', d => (d.target as SimNode).x ?? 0)
        .attr('y2', d => (d.target as SimNode).y ?? 0)

      linkLabel
        .attr('x', d => (((d.source as SimNode).x ?? 0) + ((d.target as SimNode).x ?? 0)) / 2)
        .attr('y', d => (((d.source as SimNode).y ?? 0) + ((d.target as SimNode).y ?? 0)) / 2)

      node.attr('transform', d => `translate(${d.x ?? 0},${d.y ?? 0})`)
    })

    return () => { simulation.stop() }
  }, [data])

  const edgeCount = data?.edges.length ?? 0
  const nodeCount = data?.nodes.length ?? 0

  return (
    <div className="flex flex-col h-full relative">

      {/* Controls bar */}
      <div className="flex items-center gap-5 px-4 py-3 bg-white border-b border-gray-200 shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-gray-700">Similarity threshold</span>
          <input
            type="range" min={0.1} max={0.95} step={0.05}
            value={threshold}
            onChange={e => setThreshold(parseFloat(e.target.value))}
            className="w-36 accent-blue-600"
          />
          <span className="text-sm tabular-nums text-blue-600 font-semibold w-8">
            {threshold.toFixed(2)}
          </span>
        </div>
        <div className="text-sm text-gray-400">
          {loading
            ? 'Loading…'
            : `${nodeCount} document${nodeCount !== 1 ? 's' : ''} · ${edgeCount} connection${edgeCount !== 1 ? 's' : ''}`
          }
        </div>
        <div className="ml-auto text-xs text-gray-300">Scroll to zoom · drag nodes · drag canvas to pan</div>
      </div>

      {/* Graph canvas */}
      {!loading && nodeCount === 0 ? (
        <div className="flex-1 flex items-center justify-center text-gray-400">
          <div className="text-center">
            <div className="text-4xl mb-3">🕸</div>
            <p className="text-base font-medium mb-1">No indexed documents yet</p>
            <p className="text-sm">Upload documents in the Documents tab — they'll appear here as nodes.</p>
          </div>
        </div>
      ) : (
        <svg
          ref={svgRef}
          className="flex-1 w-full bg-slate-50"
        />
      )}

      {/* Hover tooltip */}
      {tooltip && (
        <div
          className="fixed z-50 pointer-events-none bg-gray-900/90 text-white text-xs px-2.5 py-1.5 rounded-lg shadow-lg"
          style={{ left: tooltip.x + 14, top: tooltip.y - 36 }}
        >
          <div className="font-semibold">{tooltip.title}</div>
          <div className="text-gray-300">{tooltip.chunks} chunk{tooltip.chunks !== 1 ? 's' : ''}</div>
        </div>
      )}
    </div>
  )
}
