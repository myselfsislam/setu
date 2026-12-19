<script lang="ts">
  // The totals at the top of Spending and Bills. Styled by each screen.
  export let sums: string[][];   // label, value, line under it, class
</script>

<div class="sum-row">
  {#each sums as [label, value, sub, cls], i}
  {#if i}<div class="sum-divider"></div>{/if}
  <div class="sum-block">
    <div class="sum-label">{label}</div>
    <div class="sum-val {cls}">{value}</div>
    <div class="sum-sub">{sub}</div>
  </div>
  {/each}
</div>
