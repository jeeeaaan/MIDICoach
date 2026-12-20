import { msg } from "./i18n";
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
  if (info.state === "disconnected") return msg("Conecta el micrófono para continuar.");
  if (info.state === "starting") return msg("Esperando permiso del navegador…");
  if (info.state !== "listening") return "";
  if (info.feedback) return info.feedback;
  if (info.noisy) return msg("Ruido continuo. Acerca el micrófono.");
  if (info.uncertain) return msg("Señal incierta. Vuelve a tocar.");
  if (info.stuck) return msg("Prueba «Nota por nota».");
  if (info.outside) return msg("{0} {1} fuera de La1–Mi7. Usa MIDI.", info.outside, info.outside === 1 ? msg("pasaje") : msg("pasajes"));
  return "";
}
