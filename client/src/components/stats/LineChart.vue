<template>
  <div ref="root" class="chart" :style="{ height: height + 'px' }">
    <svg
      v-if="width"
      :width="width"
      :height="height"
      role="img"
      :aria-label="ariaLabel"
      @pointermove="onMove"
      @pointerleave="hover = null"
    >
      <!-- Grid + y ticks -->
      <g class="grid">
        <g v-for="t in yScale.ticks" :key="t">
          <line :x1="m.left" :x2="width - m.right" :y1="y(t)" :y2="y(t)" />
          <text v-if="defined.length" :x="m.left - 8" :y="y(t)" dy="0.32em" text-anchor="end">{{ formatY(t) }}</text>
        </g>
      </g>

      <!-- X ticks -->
      <g class="x-axis">
        <text
          v-for="(t, i) in visibleXTicks"
          :key="t.t"
          :x="x(t.t)"
          :y="height - 6"
          :text-anchor="i === 0 && x(t.t) < m.left + 20 ? 'start' : 'middle'"
        >{{ t.label }}</text>
      </g>

      <!-- Background dots (e.g. individual daily scores) -->
      <g class="scatter">
        <circle v-for="(p, i) in scatter" :key="'s' + i" :cx="x(p.t)" :cy="y(p.y)" r="2.5" />
      </g>

      <!-- Reference line (average) under the data line -->
      <g v-if="refLine" class="ref">
        <line :x1="m.left" :x2="width - m.right" :y1="y(refLine.value)" :y2="y(refLine.value)" />
        <text :x="width - m.right" :y="y(refLine.value) - 5" text-anchor="end">{{ refLine.label }}</text>
      </g>

      <!-- Hover crosshair -->
      <line
        v-if="hover"
        class="crosshair"
        :x1="x(hover.t)"
        :x2="x(hover.t)"
        :y1="m.top"
        :y2="height - m.bottom"
      />

      <!-- Data line, broken at gaps -->
      <path v-for="(d, i) in segments" :key="'p' + i" class="line" :d="d" :style="{ stroke: color }" />

      <!-- Dots: every point when sparse, otherwise just isolated points -->
      <circle
        v-for="p in visibleDots"
        :key="'d' + p.t"
        class="dot"
        :cx="x(p.t)"
        :cy="y(p.y)"
        r="4"
        :style="{ fill: color }"
      />
      <circle
        v-if="hover"
        class="dot"
        :cx="x(hover.t)"
        :cy="y(hover.y)"
        r="5"
        :style="{ fill: color }"
      />
    </svg>

    <div v-if="width && !defined.length" class="empty" :style="{ left: m.left + 'px', bottom: m.bottom + 'px', top: m.top + 'px' }">
      No plays in this period
    </div>

    <div
      v-if="hover"
      class="tooltip"
      :style="tooltipStyle"
    >
      <div v-for="(line, i) in hover.tip" :key="i" :class="{ strong: i === 0 }">{{ line }}</div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { niceTicks } from './chartScale'

const props = defineProps({
  // Line points: { t: ms, y: number|null, tip: string[] }
  points: { type: Array, required: true },
  // Faint background dots: { t: ms, y: number }
  scatter: { type: Array, default: () => [] },
  xTicks: { type: Array, default: () => [] },
  refLine: { type: Object, default: null },
  formatY: { type: Function, default: (v) => String(v) },
  time: { type: Boolean, default: false },
  height: { type: Number, default: 200 },
  color: { type: String, default: 'var(--chart-line, #2d5a3d)' },
  ariaLabel: { type: String, default: 'Line chart' }
})

const root = ref(null)
const width = ref(0)
const hover = ref(null)
let observer

onMounted(() => {
  observer = new ResizeObserver(([entry]) => { width.value = Math.floor(entry.contentRect.width) })
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())

const defined = computed(() => props.points.filter((p) => p.y != null))

const yScale = computed(() => {
  const vals = [...defined.value.map((p) => p.y), ...props.scatter.map((p) => p.y)]
  if (props.refLine) vals.push(props.refLine.value)
  if (!vals.length) return { ticks: [0, 1], lo: 0, hi: 1 }
  return niceTicks(Math.min(...vals), Math.max(...vals), { time: props.time, count: props.height < 160 ? 3 : 4 })
})

const m = computed(() => {
  const longest = defined.value.length ? Math.max(...yScale.value.ticks.map((t) => props.formatY(t).length)) : 0
  return { top: 14, right: 12, bottom: 26, left: 14 + longest * 7 }
})

const tRange = computed(() => {
  const ts = [...props.points.map((p) => p.t), ...props.scatter.map((p) => p.t)]
  const lo = Math.min(...ts)
  const hi = Math.max(...ts)
  return lo === hi ? [lo - 1, hi + 1] : [lo, hi]
})

// Drop x labels that would overlap the one before (keeping the last one)
const visibleXTicks = computed(() => {
  const w = (t) => t.label.length * 6.5
  const out = []
  for (const t of props.xTicks) {
    const prev = out[out.length - 1]
    if (prev && x(t.t) - w(t) / 2 < x(prev.t) + w(prev) / 2 + 8) {
      if (t === props.xTicks[props.xTicks.length - 1] && out.length > 1) out[out.length - 1] = t
      continue
    }
    out.push(t)
  }
  return out
})

function x(t) {
  const [lo, hi] = tRange.value
  const inset = 6
  return m.value.left + inset + ((t - lo) / (hi - lo)) * (width.value - m.value.left - m.value.right - inset * 2)
}

function y(v) {
  const { lo, hi } = yScale.value
  return m.value.top + (1 - (v - lo) / (hi - lo)) * (props.height - m.value.top - m.value.bottom)
}

const segments = computed(() => {
  const out = []
  let cur = []
  for (const p of props.points) {
    if (p.y == null) {
      if (cur.length > 1) out.push(cur)
      cur = []
    } else cur.push(p)
  }
  if (cur.length > 1) out.push(cur)
  return out.map((seg) => seg.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)},${y(p.y)}`).join(''))
})

const visibleDots = computed(() => {
  if (defined.value.length <= 16) return defined.value
  // Points with no neighbour on either side would otherwise be invisible
  return props.points.filter((p, i, arr) => p.y != null && arr[i - 1]?.y == null && arr[i + 1]?.y == null)
})

function onMove(e) {
  if (!defined.value.length) return
  const rect = root.value.getBoundingClientRect()
  const px = e.clientX - rect.left
  let nearest = null
  let dist = Infinity
  for (const p of defined.value) {
    const d = Math.abs(x(p.t) - px)
    if (d < dist) { dist = d; nearest = p }
  }
  hover.value = nearest
}

const tooltipStyle = computed(() => {
  if (!hover.value) return {}
  const px = x(hover.value.t)
  const flip = px > width.value * 0.6
  return {
    left: px + 'px',
    top: Math.max(0, y(hover.value.y) - 12) + 'px',
    transform: `translate(${flip ? 'calc(-100% - 12px)' : '12px'}, -100%)`
  }
})
</script>

<style scoped>
.chart { position: relative; width: 100%; }
svg { display: block; overflow: visible; touch-action: pan-y; }
.grid line { stroke: #e6ebe7; stroke-width: 1; }
.grid text, .x-axis text { fill: #6b6b6b; font-size: 11px; font-variant-numeric: tabular-nums; }
.scatter circle { fill: #b9c4bc; }
.ref line { stroke: #6b6b6b; stroke-width: 1.5; stroke-dasharray: 6 4; }
.ref text { fill: #6b6b6b; font-size: 11px; }
.crosshair { stroke: #c9d2cb; stroke-width: 1; }
.line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.dot { stroke: #fff; stroke-width: 2; }
.empty { position: absolute; right: 12px; display: flex; align-items: center; justify-content: center; font-size: 12px; color: #888; pointer-events: none; }
.tooltip {
  position: absolute;
  pointer-events: none;
  background: #fff;
  border: 1px solid #dfe5e0;
  border-radius: 6px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  padding: 0.4rem 0.6rem;
  font-size: 12px;
  color: #555;
  white-space: nowrap;
  z-index: 2;
}
.tooltip .strong { color: #222; font-weight: 600; }
</style>
