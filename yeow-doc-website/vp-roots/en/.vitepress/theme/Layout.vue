<script setup>
import DefaultTheme from 'vitepress/theme'
import LanguageSwitcher from './components/LanguageSwitcher.vue'

const { Layout } = DefaultTheme
</script>

<template>
  <div class="en-archive-banner" role="note">
    <strong>Read-only archive.</strong>
    This English documentation site is frozen and no longer regularly updated.
    For the current documentation, see the
    <a href="https://cn.yexin.wiki/yeow/v1/" target="_blank" rel="noopener">Chinese documentation site</a>
    (maintained).
  </div>
  <Layout>
    <template #nav-bar-content-after>
      <LanguageSwitcher />
    </template>
  </Layout>
</template>

<style scoped>
.en-archive-banner {
  padding: 8px 16px;
  font-size: 13px;
  line-height: 1.5;
  text-align: center;
  color: var(--vp-c-text-1, #333);
  background: var(--vp-c-warning-soft, #fff4d6);
  border-bottom: 1px solid var(--vp-c-divider, #e2e2e3);
}
.en-archive-banner a {
  color: var(--vp-c-brand-1, #3451b2);
  text-decoration: underline;
}
</style>
