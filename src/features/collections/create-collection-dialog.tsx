"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field, Input, Textarea, describedBy } from "@/components/ui/field";
import { PlusIcon } from "@/components/ui/icons";
import { ERROR_CODES, describeError, isApiError } from "@/lib/api/errors";
import { CreateCollectionInputSchema, LIMITS } from "@/lib/api/schemas";
import { useHydrated } from "@/lib/use-hydrated";
import { useCreateCollection } from "./queries";

type FieldErrors = Partial<Record<"name" | "description", string>>;

/** Validates with the same schema the BFF uses, then maps server errors back to fields. */
export function CreateCollectionDialog({
  triggerLabel = "New collection",
}: {
  triggerLabel?: string;
}) {
  const router = useRouter();
  const create = useCreateCollection();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const hydrated = useHydrated();
  const nameId = useId();
  const descriptionId = useId();

  const reset = () => {
    setName("");
    setDescription("");
    setErrors({});
    create.reset();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = CreateCollectionInputSchema.safeParse({
      name,
      description: description.trim() === "" ? undefined : description,
    });
    if (!parsed.success) {
      const fieldErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if ((field === "name" || field === "description") && !fieldErrors[field]) {
          fieldErrors[field] = issue.message;
        }
      }
      setErrors(fieldErrors);
      return;
    }

    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: (collection) => {
        setOpen(false);
        reset();
        router.push(`/collections/${collection.id}`);
      },
      onError: (error) => {
        if (isApiError(error) && error.code === ERROR_CODES.duplicateCollection) {
          setErrors({ name: "A collection with this name already exists." });
        }
      },
    });
  };

  const serverError =
    create.isError &&
    !(isApiError(create.error) && create.error.code === ERROR_CODES.duplicateCollection)
      ? describeError(create.error)
      : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="primary" disabled={!hydrated}>
          <PlusIcon className="size-3.5" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent
        title="New collection"
        description="A collection is an isolated set of documents with its own search index."
      >
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Field
            id={nameId}
            label="Name"
            error={errors.name}
            hint={`Up to ${LIMITS.collectionName.max} characters.`}
          >
            <Input
              id={nameId}
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={describedBy(nameId, true, errors.name)}
              autoComplete="off"
              maxLength={LIMITS.collectionName.max + 20}
              required
              autoFocus
            />
          </Field>
          <Field
            id={descriptionId}
            label={
              <>
                Description <span className="font-normal text-fg-subtle">(optional)</span>
              </>
            }
            error={errors.description}
            hint={`${description.length}/${LIMITS.collectionDescription.max}`}
          >
            <Textarea
              id={descriptionId}
              name="description"
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              aria-invalid={errors.description ? true : undefined}
              aria-describedby={describedBy(descriptionId, true, errors.description)}
            />
          </Field>

          {serverError ? (
            <Callout tone="error" role="alert" title={serverError.title}>
              {serverError.message}
            </Callout>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="primary" loading={create.isPending}>
              Create collection
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
