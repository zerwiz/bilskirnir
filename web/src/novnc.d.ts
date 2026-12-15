declare module '@novnc/novnc' {
  export interface RFBOptions { shared?: boolean; credentials?: { username?: string; password?: string; target?: string }; repeaterID?: string; wsProtocols?: string[] }
  export default class RFB extends EventTarget {
    constructor(target: HTMLElement, urlOrChannel: string | WebSocket, options?: RFBOptions);
    viewOnly: boolean;
    scaleViewport: boolean;
    resizeSession: boolean;
    clipViewport: boolean;
    focusOnClick: boolean;
    showDotCursor: boolean;
    background: string;
    qualityLevel: number;
    compressionLevel: number;
    disconnect(): void;
    focus(): void;
    blur(): void;
    sendCtrlAltDel(): void;
    /** A key press and release (or only one of them when `down` is given); `code` may be null. */
    sendKey(keysym: number, code: string | null, down?: boolean): void;
  }
}
