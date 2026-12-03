/** Find the stored answer ID for one learner across assignment versions. */
export function resolveQuestionEvidenceKey({
  baseId,
  templateId,
  instanceIds,
  hasEvidence,
  usedIds,
}: {
  baseId: string;
  templateId?: string;
  instanceIds: string[];
  hasEvidence: (id: string) => boolean;
  usedIds?: ReadonlySet<string>;
}): string | undefined {
  // Older attempts can retain a base ID even if a personal version was generated later.
  return [baseId, ...instanceIds, templateId].find((id): id is string =>
    Boolean(id && !usedIds?.has(id) && hasEvidence(id)),
  );
}
