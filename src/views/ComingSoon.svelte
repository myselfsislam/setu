<script lang="ts">
  export let title: string;
  export let description: string;
</script>

<main class="coming" id="main" tabindex="-1">
  <div class="coming-inner">
    <div class="coming-icon">🛠️</div>
    <h2 class="coming-title">{title}</h2>
    <p class="coming-desc">{description}</p>
    <a href="/setu/legacy.html" class="btn btn-primary">Use current version →</a>
  </div>
</main>

<style>
  .coming {
    flex: 1;
    display: grid;
    place-items: center;
    padding: 32px 24px;
    min-height: 50dvh;
  }

  .coming-inner {
    max-width: 320px;
    text-align: center;
  }

  .coming-icon { font-size: 48px; margin-bottom: 20px; }

  .coming-title {
    font-size: 20px;
    font-weight: 700;
    margin-bottom: 10px;
    color: var(--ink);
  }

  .coming-desc {
    font-size: 15px;
    color: var(--soft);
    line-height: 1.6;
    margin-bottom: 24px;
  }
</style>
