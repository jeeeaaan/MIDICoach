import { OpenSheetMusicDisplay, type VexFlowGraphicalNote } from "opensheetmusicdisplay";
import type { ImportedScore, WrittenNote } from "./model";

export interface Drawing {
  measures: SVGGElement[][];
  notes: Map<string, Element>;
}

// Solo se entrega al visor un documento local ya validado, nunca una URL ni el ZIP.
function displayDocument(score: ImportedScore) {
  const doc = new DOMParser().parseFromString(score.xml, "application/xml");
  if (doc.documentElement.localName !== "score-partwise") throw new Error("MusicXML");
  doc.doctype?.remove();
  // La capa editable representa la digitación una sola vez, incluida la que viene del archivo.
  for (const item of doc.querySelectorAll("image, credit-image, link, part-link, opus, fingering")) item.remove();
  for (const item of doc.querySelectorAll("[color], [font-family]")) {
    item.removeAttribute("color");
    item.removeAttribute("font-family");
  }
  // Mantener los valores de reserva del importador solo en la copia destinada al dibujo.
  const first = doc.querySelector("part > measure")!;
  const attributes = first.querySelector("attributes") ?? doc.createElement("attributes");
  if (!attributes.parentNode) first.prepend(attributes);
  if (!attributes.querySelector("divisions")) {
    const divisions = doc.createElement("divisions");
    divisions.textContent = "1";
    attributes.prepend(divisions);
  }
  if (!attributes.querySelector("time")) {
    const time = doc.createElement("time");
    for (const name of ["beats", "beat-type"]) {
      const item = doc.createElement(name);
      item.textContent = "4";
      time.append(item);
    }
    attributes.append(time);
  }
  return doc;
}

function key(staff: number, offset: number, midi?: number) {
  return [staff, Math.round(offset * 1e6), midi ?? "rest"].join(":");
}

/** La partitura se dibuja en orden escrito, sin desplegar las repeticiones del motor. */
function references(viewer: OpenSheetMusicDisplay, score: ImportedScore): Drawing {
  const measures: SVGGElement[][] = [];
  const notes = new Map<string, Element>();
  for (const [index, bar] of score.part.measures.entries()) {
    const candidates = new Map<string, WrittenNote[]>();
    for (const note of bar.events) {
      const k = key(note.staff, note.offset, note.pitch?.midi);
      const bucket = candidates.get(k) ?? [];
      bucket.push(note);
      candidates.set(k, bucket);
    }
    const groups: SVGGElement[] = [];
    for (const [staffIndex, measure] of viewer.GraphicSheet.MeasureList[index].entries()) {
      const group = measure.getSVGGElement();
      group.dataset.measureIndex = String(index);
      groups.push(group);
      for (const entry of measure.staffEntries) {
        for (const voice of entry.graphicalVoiceEntries) {
          for (const graphical of voice.notes) {
            const source = graphical.sourceNote;
            const origin = source.ParentVoiceEntry;
            // OSMD expresa tiempos en redondas y alturas desde Do0, una octava sobre el cero MIDI.
            const midi = source.isRest() ? undefined : source.Pitch.getHalfTone() + 12;
            const options = candidates.get(key(staffIndex + 1, origin.Timestamp.RealValue * 4, midi));
            if (!options?.length) continue; // silencios de relleno creados por el grabador
            const match = options.findIndex(n => n.voice === String(origin.ParentVoice.VoiceId));
            const [written] = options.splice(Math.max(0, match), 1);
            const shared = source.visibleUnisonNoteSharingNotehead();
            const vf = (shared ? viewer.EngravingRules.GNote(shared) : graphical) as VexFlowGraphicalNote;
            const head = vf.getNoteheadSVGs()?.[vf.vfnoteIndex];
            if (!head) continue;
            notes.set(written.id, head);
            head.dataset.writtenId = head.dataset.writtenId ? head.dataset.writtenId + " " + written.id : written.id;
          }
        }
      }
    }
    if (!groups.length) throw new Error("Missing measure");
    measures.push(groups);
  }
  if (!notes.size) throw new Error("Missing notation");
  return { measures, notes };
}

export async function engrave(container: HTMLElement, score: ImportedScore, signal: AbortSignal) {
  const viewer = new OpenSheetMusicDisplay(container, {
    backend: "svg", autoResize: false, keepWarm: false, disableCursor: true,
    drawCredits: false, drawTitle: false, drawPartNames: false, coloringEnabled: false,
    drawMeasureNumbers: true, measureNumberInterval: 1, useXMLMeasureNumbers: true,
    autoGenerateMultipleRestMeasuresFromRestMeasures: false,
    newSystemFromXML: false, newPageFromXML: false, newSystemFromNewPageInXML: false,
  });
  signal.addEventListener("abort", () => viewer.destroy(), { once: true });
  const rules = viewer.EngravingRules;
  rules.PageLeftMargin = 2.5;
  rules.PageRightMargin = 2.5;
  rules.PageTopMargin = 2;
  rules.PageBottomMargin = 2;
  rules.StretchLastSystemLine = true;
  await viewer.load(displayDocument(score));
  return {
    draw(width: number, zoom: number) {
      const scale = Math.min(1, width / 320) * zoom / 100;
      container.style.width = Math.max(width, Math.round(320 * scale)) + "px";
      viewer.Zoom = scale;
      viewer.render();
      return references(viewer, score);
    },
  };
}
