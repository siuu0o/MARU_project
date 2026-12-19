import type { Page } from '@playwright/test';
/** Canvas can exist before R3F registers its root, or briefly lose it on remount. */
export async function r3fState(page: Page, selector: string) {
  return page.evaluate(async selector => {
    const canvas = document.querySelector(selector), urls = [...new Set(performance.getEntriesByType('resource').filter(entry => entry.name.includes('/@react-three_fiber.js')).map(entry => entry.name))].reverse();
    if (!canvas) return null;
    let state: any;
    for (const url of urls) { const { _roots } = await import(/* @vite-ignore */ url); state = _roots.get(canvas)?.store?.getState(); if (state) break; }
    if (!state?.camera || !state.internal?.active) return null;
    const directional: number[] = [], videos: Array<{ ready: number; time: number; width: number }> = [];
    state.scene.traverse((object: any) => {
      if (object.isDirectionalLight) directional.push(object.intensity);
      const video = object.material?.map?.isVideoTexture && object.material.map.image;
      if (video) videos.push({ ready: video.readyState, time: video.currentTime, width: video.videoWidth });
    });
    return { position: state.camera.position.toArray() as number[], quaternion: state.camera.quaternion.toArray() as number[], frameloop: state.frameloop as string, size: { width: state.size.width as number, height: state.size.height as number }, directional, videos };
  }, selector);
}
