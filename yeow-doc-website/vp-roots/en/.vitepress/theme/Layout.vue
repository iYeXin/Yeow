<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import DefaultTheme from 'vitepress/theme'
import LanguageSwitcher from './components/LanguageSwitcher.vue'

const { Layout } = DefaultTheme
const banner = ref(null)
let observer

// VitePress fixed nav/sidebar/content use --vp-layout-top-height for the
// #layout-top slot. The notice wraps on narrow screens, so keep the value in
// sync with its real rendered height instead of assuming a fixed height.
function syncBannerHeight() {
  const height = banner.value?.offsetHeight ?? 0
  document.documentElement.style.setProperty('--vp-layout-top-height', `${height}px`)
}

onMounted(() => {
  syncBannerHeight()
  observer = new ResizeObserver(syncBannerHeight)
  if (banner.value) observer.observe(banner.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  document.documentElement.style.removeProperty('--vp-layout-top-height')
})
</script>

<template>
  <Layout>
    <template #layout-top>
      <div ref="banner" class="en-archive-banner" role="note">
        <strong>Read-only archive.</strong>
        This English documentation site is frozen and no longer regularly updated.
        For the current documentation, see the
        <a href="https://cn.yexin.wiki/yeow/v1/" target="_blank" rel="noopener">Chinese documentation site</a>
        (maintained).
      </div>
    </template>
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
