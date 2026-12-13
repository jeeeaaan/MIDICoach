import type { MicState } from "./audio/micInput";

export type MicDisplayState = MicState | "disconnected";

export interface MicNotice {
  state: MicDisplayState;
  feedback: string;
  uncertain: boolean;
  noisy: boolean;
  stuck: boolean;
  outside: number;
}

/** Un solo aviso. Una tecla identificada da una pista más útil que el ruido de fondo. */
export function micNotice(info: MicNotice): string {
  if (info.state === "disconnected") return "Conecta el micrófono para continuar.";
  if (info.state === "starting") return "Esperando permiso del navegador…";
  if (info.state !== "listening") return "";
  if (info.feedback) return info.feedback;
  if (info.noisy) return "Ruido continuo. Acerca el micrófono.";
  if (info.uncertain) return "Señal incierta. Vuelve a tocar.";
  if (info.stuck) return "Prueba «Nota por nota».";
  if (info.outside) return `${info.outside} ${info.outside === 1 ? "pasaje" : "pasajes"} fuera de La1–Mi7. Usa MIDI.`;
  return "";
}
