<script lang="ts">
  export let title: string;
  export let d: string;   // icon path
</script>

<div class="sec-header">
  <div class="sec-icon">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
  </div>
  <h2>{title}</h2>
</div>

<style>
  .sec-header {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 18px;
  }
  .sec-icon {
    width: 32px; height: 32px;
    border-radius: 8px;
    background: var(--t-indigo);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .sec-icon svg {
    width: 16px; height: 16px;
    color: var(--indigo);
  }
  .sec-header h2 {
    font-size: 15px;
    font-weight: 700;
    color: var(--ink);
    margin: 0;
  }
</style>
