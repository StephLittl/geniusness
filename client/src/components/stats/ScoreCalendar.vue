<template>
  <div class="calendar">
    <div class="legend" aria-hidden="true">
      <span>Your worst</span>
      <span v-for="(c, i) in RAMP" :key="c" class="swatch" :style="{ background: c }" :title="LEVEL_NAMES[i]" />
      <span>Your best</span>
      <span class="legend-note">compared with your other scores in this range</span>
    </div>

    <div class="months">
      <section v-for="month in months" :key="month.key" class="month">
        <h4>{{ month.title }}</h4>
        <div class="grid">
          <div v-for="d in WEEKDAYS" :key="d" class="dow">{{ d[0] }}</div>
          <div v-for="n in month.lead" :key="'lead' + n" class="cell blank" />
          <div
            v-for="cell in month.days"
            :key="cell.date"
            class="cell"
            :class="{ out: !cell.inRange, played: cell.score != null }"
            :style="cell.style"
            :title="cell.title"
          >
            <span class="day">{{ cell.day }}</span>
            <span v-if="cell.score != null" class="score">{{ cell.label }}</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import {
  WEEKDAYS, addDays, formatLongDate, formatMonth, scoreLabel, monthKey, nextMonth, qualityRanks, weekdayIndex
} from '../../lib/statsUtils'

const props = defineProps({
  scores: { type: Array, required: true },
  from: { type: String, required: true },
  to: { type: String, required: true },
  game: { type: Object, required: true }
})

// One-hue sequential ramp: light = your weaker days, dark = your best
const RAMP = ['#e4f2e7', '#bfe0c7', '#8cc49b', '#4e9a66', '#2d6b40']
const LEVEL_NAMES = ['Bottom 20%', '20–40%', 'Middle', '60–80%', 'Top 20%']

const months = computed(() => {
  const byDate = new Map(props.scores.map((s) => [s.date, Number(s.score)]))
  const ranks = qualityRanks(props.scores, props.game)
  const out = []
  for (let key = monthKey(props.from); key <= monthKey(props.to); key = nextMonth(key)) {
    const first = `${key}-01`
    const days = []
    for (let d = first; monthKey(d) === key; d = addDays(d, 1)) {
      const score = byDate.get(d)
      const inRange = d >= props.from && d <= props.to
      let style = null
      let title = formatLongDate(d)
      if (score != null) {
        const level = Math.min(4, Math.floor(ranks.get(d) * 5))
        style = { background: RAMP[level], color: level >= 3 ? '#fff' : '#1f2d23' }
        title += ` · ${scoreLabel(score, props.game)} · ${LEVEL_NAMES[level]} of your days`
      } else if (inRange) {
        title += ' · not played'
      }
      days.push({
        date: d,
        day: Number(d.slice(8)),
        score,
        label: score != null ? scoreLabel(score, props.game) : '',
        inRange,
        style,
        title
      })
    }
    out.push({ key, title: formatMonth(key), lead: weekdayIndex(first), days })
  }
  return out.reverse() // newest month first
})
</script>

<style scoped>
.legend { display: flex; align-items: center; gap: 4px; font-size: 12px; color: #666; margin-bottom: 1rem; flex-wrap: wrap; }
.legend .swatch { width: 16px; height: 16px; border-radius: 3px; }
.legend-note { margin-left: 0.5rem; color: #888; }
.months { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1.5rem 2rem; }
.month h4 { margin: 0 0 0.5rem; font-size: 0.9rem; color: #2d5a3d; font-weight: 600; }
.grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
.dow { font-size: 10px; color: #888; text-align: center; padding-bottom: 2px; }
.cell {
  aspect-ratio: 1;
  border-radius: 4px;
  background: #f5f7f5;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
}
.cell.blank { background: none; }
.cell.out { opacity: 0.35; }
.day { position: absolute; top: 2px; left: 4px; font-size: 9px; opacity: 0.7; }
.cell:not(.played) .day { color: #999; }
.score { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; margin-top: 6px; }
</style>
