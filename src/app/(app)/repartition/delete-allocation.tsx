"use client";

/** Supprime une saisie de la page, après confirmation. */
export function DeleteAllocation({
  id,
  table,
  action,
}: {
  id: string;
  table: "surplus" | "allocation";
  action: (formData: FormData) => Promise<void>;
}) {
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("Supprimer cette saisie ?")) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="table" value={table} />
      <button type="submit" className="text-sm font-medium text-rouge-700 underline">
        Supprimer
      </button>
    </form>
  );
}
