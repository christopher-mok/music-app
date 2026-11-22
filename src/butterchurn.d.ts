/* Butterchurn ships no types. These cover only what the visualizer uses. */

declare module 'butterchurn' {
  export interface Visualizer {
    connectAudio(node: AudioNode): void;
    disconnectAudio(node: AudioNode): void;
    loadPreset(preset: object, blendSeconds: number): void;
    loadExtraImages(images: object): void;
    setRendererSize(width: number, height: number): void;
    render(options?: { elapsedTime?: number }): void;
  }
  const butterchurn: {
    createVisualizer(
      context: AudioContext,
      canvas: HTMLCanvasElement,
      options: { width: number; height: number; pixelRatio: number },
    ): Visualizer;
  };
  export default butterchurn;
}

declare module 'butterchurn/lib/butterchurnExtraImages.min.js' {
  const images: { getImages(): object };
  export default images;
}

declare module 'butterchurn-presets' {
  const pack: { getPresets(): Record<string, object> };
  export default pack;
}

declare module 'butterchurn-presets/lib/butterchurnPresetsExtra.min.js' {
  const pack: { getPresets(): Record<string, object> };
  export default pack;
}

declare module '*.jpg' {
  const url: string;
  export default url;
}
