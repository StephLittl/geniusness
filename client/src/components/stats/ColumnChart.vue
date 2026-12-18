<template>
  <div ref="root" class="chart" :style="{ height: height + 'px' }">
    <svg v-if="width" :width="width" :height="height" role="img" :aria-label="ariaLabel" @pointerleave="hover = null">
      <g class="grid">
        <g v-for="t in yScale.ticks" :key="t">
          <line :x1="m.left" :x2="width - m.right" :y1="y(t)" :y2="y(t)" />
          <text v-if="hasData" :x="m.left - 8" :y="y(t)" dy="0.32em" text-anchor="end">{{ formatY(t) }}</text>
        </g>
      </g>

      <g v-for="(b, i) in bars" :key="b.label">
        <!-- Full-height band is the hover target, wider than the bar itself -->
        <rect
          class="band"
          :class="{ active: hover === i }"
          :x="bandX(i)"
          :y="m.top"
          :width="band"
          :height="plotH"
          @pointerenter="hover = i"
        />
        <path
          v-if="b.value != null && b.value !== 0"
          class="bar"
          :d="barPath(i, b.value)"
          :style="{ fill: b.emphasis ? emphasisColor : color }"
        />
        <text
          v-if="b.capLabel"
          class="cap"
          :x="bandX(i) + band / 2"
          :y="y(b.value) - 6"
          text-anchor="middle"
        >{{ b.capLabel }}</text>
        <text
          v-if="showLabel(i)"
          class="x-label"
          :x="bandX(i) + band / 2"
          :y="height - 6"
          text-anchor="middle"
        >{{ b.label }}</text>
      </g>

      <g v-if="refLine" class="ref">
        <line :x1="m.left" :x2="width - m.right" :y1="y(refLine.value)" :y2="y(refLine.value)" />
        <text :x="width - m.right" :y="y(refLine.value) - 5" text-anchor="end">{{ refLine.label }}</text>
      </g>
    </svg>

    <div v-if="width && !hasData" class="empty" :style="{ left: m.left + 'px', bottom: m.bottom + 'px', top: m.top + 'px' }">
      No plays in this period
    </div>

    <div v-if="hover != null && bars[hover]" class="tooltip" :style="tooltipStyle">
      <div v-for="(line, i) in bars[hover].tip" :key="i" :class="{ strong: i === 0 }">{{ line }}</div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { niceTicks } from './chartScale'

const props = defineProps({
  // { label, value: number|null, tip: string[], emphasis?: bool, capLabel?: string }
  bars: { type: Array, required: true },
  refLine: { type: Object, default: null },
  formatY: { type: Function, default: (v) => String(v) },
  time: { type: Boolean, default: false },
  height: { type: Number, default: 200 },
  color: { type: String, default: '#8fbf9c' },
  emphasisColor: { type: String, default: '#2d5a3d' },
  ariaLabel: { type: String, default: 'Column chart' }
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

const hasData = computed(() => props.bars.some((b) => b.value))

const yScale = computed(() => {
  const vals = props.bars.map((b) => b.value).filter((v) => v != null)
  if (props.refLine) vals.push(props.refLine.value)
  if (!vals.length) return { ticks: [0, 1], lo: 0, hi: 1 }
  return niceTicks(0, Math.max(...vals), { time: props.time, zero: true })
})

const m = computed(() => {
  const longest = Math.max(...yScale.value.ticks.map((t) => props.formatY(t).length))
  return { top: 18, right: 8, bottom: 26, left: 14 + longest * 7 }
})

const plotH = computed(() => props.height - m.value.top - m.value.bottom)
const band = computed(() => (width.value - m.value.left - m.value.right) / Math.max(1, props.bars.length))
const barW = computed(() => Math.min(24, Math.max(4, band.value - 2)))

function bandX(i) {
  return m.value.left + i * band.value
}

function y(v) {
  const { lo, hi } = yScale.value
  return m.value.top + (1 - (v - lo) / (hi - lo)) * plotH.value
}

// Column with a 4px rounded top and a square base
function barPath(i, v) {
  const x0 = bandX(i) + (band.value - barW.value) / 2
  const x1 = x0 + barW.value
  const base = y(0)
  const top = y(v)
  const r = Math.min(4, (base - top) / 2, barW.value / 2)
  return `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x1 - r}Q${x1},${top} ${x1},${top + r}V${base}Z`
}

// Thin out x labels when they would collide
function showLabel(i) {
  const longest = Math.max(...props.bars.map((b) => b.label.length))
  const every = Math.max(1, Math.ceil((longest * 6.5 + 6) / band.value))
  return i % every === 0
}

const tooltipStyle = computed(() => {
  const i = hover.value
  const b = props.bars[i]
  const cx = bandX(i) + band.value / 2
  const flip = cx > width.value * 0.6
  const top = b.value != null ? y(b.value) : y(0)
  return {
    left: cx + 'px',
    top: Math.max(0, top - 8) + 'px',
    transform: `translate(${flip ? 'calc(-100% - 10px)' : '10px'}, -100%)`
  }
})
</script>

<style scoped>
.chart { position: relative; width: 100%; }
svg { display: block; overflow: visible; }
.grid line { stroke: #e6ebe7; stroke-width: 1; }
.grid text, .x-label { fill: #6b6b6b; font-size: 11px; font-variant-numeric: tabular-nums; }
.cap { fill: #333; font-size: 11px; font-weight: 600; }
.band { fill: transparent; }
.band.active { fill: rgba(45, 90, 61, 0.06); }
.bar { pointer-events: none; }
.ref { pointer-events: none; }
.ref line { stroke: #6b6b6b; stroke-width: 1.5; stroke-dasharray: 6 4; }
.ref text { fill: #6b6b6b; font-size: 11px; }
.empty { position: absolute; right: 8px; display: flex; align-items: center; justify-content: center; font-size: 12px; color: #888; pointer-events: none; }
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
