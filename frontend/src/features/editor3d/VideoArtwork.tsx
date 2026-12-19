import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { SRGBColorSpace, VideoTexture } from 'three';
import type { PlacementDraft } from '../../lib/api/generated/contract';

export function VideoArtwork({ url, placement, paused = false, refresh }: { url: string; placement: PlacementDraft; paused?: boolean; refresh: () => void }) {
  const { invalidate } = useThree();
  const [media, setMedia] = useState<{ video: HTMLVideoElement; texture: VideoTexture } | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous'; video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'metadata'; video.src = url;
    const texture = new VideoTexture(video); texture.colorSpace = SRGBColorSpace;
    setMedia({ video, texture }); setMessage('');
    const failed = () => { setMessage('영상 파일을 불러오지 못했습니다.'); refresh(); };
    const ready = () => { setMessage(''); invalidate(); };
    video.addEventListener('error', failed); video.addEventListener('loadeddata', ready);
    return () => { video.pause(); video.removeEventListener('error', failed); video.removeEventListener('loadeddata', ready); video.removeAttribute('src'); video.load(); texture.dispose(); };
  }, [url, invalidate, refresh]);
  useEffect(() => {
    if (!media) return;
    const { video } = media; let disposed = false, frame = 0;
    const tick = () => invalidate();
    const render = () => { if (disposed) return; invalidate(); frame = video.requestVideoFrameCallback(render); };
    const play = () => {
      if (paused || document.hidden) { video.pause(); return; }
      void video.play().catch(() => { if (!disposed) setMessage('영상을 재생하려면 눌러 주세요.'); });
    };
    if (video.requestVideoFrameCallback) frame = video.requestVideoFrameCallback(render);
    else video.addEventListener('timeupdate', tick);
    document.addEventListener('visibilitychange', play); play();
    return () => { disposed = true; video.pause(); if (video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(frame); video.removeEventListener('timeupdate', tick); document.removeEventListener('visibilitychange', play); };
  }, [media, paused, invalidate]);
  return <>
    <mesh><boxGeometry args={[placement.widthM, placement.heightM, placement.depthM]} /><meshStandardMaterial map={media?.texture ?? null} color={media ? 'white' : '#9f866b'} /></mesh>
    {message && <Html center><div className="v3-video-message" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}><p>{message}</p><button type="button" onClick={() => {
      if (media?.video.error) refresh();
      else void media?.video.play().then(() => setMessage('')).catch(() => setMessage('재생하지 못했습니다. 브라우저와 파일 형식을 확인해 주세요.'));
    }}>영상 재생 / 다시 불러오기</button></div></Html>}
  </>;
}
