import { describe, it, expect } from "vitest";
import { buildCandidatePipeline } from "@/lib/search/pipeline-stages";
import { normalizeText } from "@/lib/search/normalizer";

/**
 * La pipeline de búsqueda proyecta un conjunto fijo de campos. Si `origin` o
 * `externalId` no se proyectan, el mapper resuelve TODOS los resultados como
 * "manual" y el precio en ARS se calcula con la cotización cripto en vez de
 * la oficial.
 */
describe("pipeline de búsqueda — campos proyectados", () => {
  it("proyecta el origin y el externalId del producto", () => {
    const tokens = {
      raw: ["dvr"],
      expandedRaw: ["dvr"],
      normalized: ["dvr"],
      stopwords: [],
      synonyms: [],
      categoryHint: null,
      bigrams: [],
    } as any;

    const pipeline = buildCandidatePipeline(tokens, {}, normalizeText("dvr"));

    const project = pipeline.find((stage: any) => stage.$project)?.$project;

    expect(project).toBeDefined();
    expect(project.origin).toBe(1);
    expect(project.externalId).toBe(1);
  });
});
