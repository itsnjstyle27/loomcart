"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Link2, Plus, Trash2, Upload } from "lucide-react";
import { saveProductAction } from "@/actions/admin";
import type { ProductFormOptions, ProductInput } from "@/server/admin/product-admin.service";
import { Button } from "@/components/ui/button";
import { Field, FormAlert, Input, Label, NativeSelect, Textarea } from "@/components/ui/field";
import { SmartImage } from "@/components/ui/smart-image";
import { ApiError } from "@/lib/api-client";
import { unsplashUrl } from "@/shared/images";
import { cn } from "@/lib/utils";

type VariantRow = {
  id?: string;
  sku: string;
  colorName: string;
  colorHex: string;
  size: string;
  priceOverride: string;
  lowStockThreshold: string;
  isActive: boolean;
  initialStock: string;
};
type ImageRow = { url: string; alt: string; colorName: string };
type Values = {
  name: string;
  slug: string;
  description: string;
  brandId: string;
  categoryId: string;
  gender: "WOMEN" | "MEN" | "UNISEX";
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  price: string;
  compareAt: string;
  material: string;
  style: string;
  fit: string;
  tags: string;
  careInstructions: string;
  images: ImageRow[];
  variants: VariantRow[];
};

const sizeSets = {
  ALPHA: { label: "Tops / apparel (XS–XL)", sizes: ["XS", "S", "M", "L", "XL"] },
  WAIST: { label: "Waist (28–36)", sizes: ["28", "30", "32", "34", "36"] },
  SHOES: { label: "Footwear (UK 6–10)", sizes: ["UK 6", "UK 7", "UK 8", "UK 9", "UK 10"] },
  ONE: { label: "One size", sizes: ["One Size"] },
} as const;

const rupees = (minor: number | null | undefined) => (minor === null || minor === undefined ? "" : (minor / 100).toFixed(minor % 100 === 0 ? 0 : 2));
const toMinor = (value: string) => (value.trim() === "" ? null : Math.round(Number(value) * 100));
const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 180);

function toValues(input: ProductInput | undefined, options: ProductFormOptions): Values {
  return {
    name: input?.name ?? "",
    slug: input?.slug ?? "",
    description: input?.description ?? "",
    brandId: input?.brandId ?? "",
    categoryId: input?.categoryId ?? "",
    gender: input?.gender ?? "UNISEX",
    status: input?.status ?? "DRAFT",
    price: rupees(input?.priceMinor),
    compareAt: rupees(input?.compareAtPriceMinor),
    material: input?.material ?? "",
    style: input?.style ?? options.styles[0] ?? "",
    fit: input?.fit ?? "",
    tags: (input?.tags ?? []).join(", "),
    careInstructions: input?.careInstructions ?? "",
    images: (input?.images ?? []).map((image) => ({ url: image.url, alt: image.alt, colorName: image.colorName ?? "" })),
    variants: (input?.variants ?? []).map((variant) => ({
      id: variant.id,
      sku: variant.sku ?? "",
      colorName: variant.colorName,
      colorHex: variant.colorHex,
      size: variant.size,
      priceOverride: rupees(variant.priceOverrideMinor),
      lowStockThreshold: String(variant.lowStockThreshold ?? 5),
      isActive: variant.isActive ?? true,
      initialStock: "0",
    })),
  };
}

function toInput(values: Values): ProductInput {
  return {
    name: values.name,
    slug: values.slug,
    description: values.description,
    brandId: values.brandId,
    categoryId: values.categoryId,
    gender: values.gender,
    status: values.status,
    priceMinor: toMinor(values.price) ?? 0,
    compareAtPriceMinor: toMinor(values.compareAt),
    material: values.material,
    style: values.style,
    fit: values.fit.trim() || null,
    tags: values.tags
      .split(",")
      .map((tag) => slugify(tag))
      .filter(Boolean),
    careInstructions: values.careInstructions,
    images: values.images.map((image) => ({ url: image.url, alt: image.alt, colorName: image.colorName || null })),
    variants: values.variants.map((variant) => ({
      ...(variant.id ? { id: variant.id } : {}),
      sku: variant.sku,
      colorName: variant.colorName,
      colorHex: variant.colorHex,
      size: variant.size,
      priceOverrideMinor: toMinor(variant.priceOverride),
      lowStockThreshold: Number.parseInt(variant.lowStockThreshold, 10) || 0,
      isActive: variant.isActive,
      initialStock: variant.id ? 0 : Number.parseInt(variant.initialStock, 10) || 0,
    })),
  };
}

/**
 * Product editor: one form for the whole aggregate (fields, imagery, variant matrix), saved
 * through a Server Action that re-validates everything with the shared zod schema. Prices
 * are typed in rupees and converted to integer paise before they leave the browser.
 */
export function ProductEditor({
  productId,
  initial,
  options,
  stock = {},
}: {
  productId: string | null;
  initial?: ProductInput;
  options: ProductFormOptions;
  stock?: Record<string, { stock: number; reserved: number }>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [slugTouched, setSlugTouched] = useState(Boolean(productId));
  const form = useForm<Values>({ defaultValues: toValues(initial, options) });
  const { register, control, handleSubmit, setValue, formState } = form;
  const images = useFieldArray({ control, name: "images" });
  const variants = useFieldArray({ control, name: "variants" });
  const watchedVariants = useWatch({ control, name: "variants" });
  const watchedImages = useWatch({ control, name: "images" });
  const watchedSlug = useWatch({ control, name: "slug" });
  const watchedName = useWatch({ control, name: "name" });
  const colors = [...new Set((watchedVariants ?? []).map((variant) => variant.colorName.trim()).filter(Boolean))];
  const error = (key: string) => errors[key]?.[0];

  const submit = handleSubmit((values) => {
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const result = await saveProductAction(productId, toInput(values));
      if (!result.ok) {
        const mapped = Object.fromEntries(
          Object.entries(result.fieldErrors ?? {}).map(([key, value]) => [key.replace(/^priceMinor$/, "price").replace(/^compareAtPriceMinor$/, "compareAt").replace(/PriceMinor$|Minor$/, ""), value]),
        );
        setErrors(mapped);
        setFormError(result.message);
        toast.error(result.message);
        return;
      }
      toast.success(productId ? "Product saved" : "Product created");
      if (!productId) router.push(`/admin/products/${result.id}` as Route);
      else form.reset(values);
    });
  });

  return (
    <form onSubmit={submit} noValidate className="pb-24">
      {formError ? (
        <div className="mb-6">
          <FormAlert>
            {formError}
            {Object.keys(errors).length ? <span className="block text-xs">Check the highlighted fields below.</span> : null}
          </FormAlert>
        </div>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-4">
          <Section title="Details">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="name" label="Name" error={error("name")} className="sm:col-span-2">
                <Input
                  id="name"
                  aria-invalid={Boolean(error("name"))}
                  {...register("name", {
                    onChange: (event: { target: { value: string } }) => {
                      if (!slugTouched) setValue("slug", slugify(event.target.value));
                    },
                  })}
                  maxLength={180}
                />
              </Field>
              <Field id="slug" label="URL slug" error={error("slug")} hint={<>Product URL: /products/{watchedSlug || "…"}</>} className="sm:col-span-2">
                <Input id="slug" aria-invalid={Boolean(error("slug"))} {...register("slug", { onChange: () => setSlugTouched(true) })} className="font-mono text-xs" maxLength={180} />
              </Field>
              <Field id="description" label="Description" error={error("description")} className="sm:col-span-2">
                <Textarea id="description" aria-invalid={Boolean(error("description"))} {...register("description")} rows={5} maxLength={5000} />
              </Field>
              <Field id="material" label="Material" error={error("material")}>
                <Input id="material" {...register("material")} placeholder="100% organic cotton, 280 GSM" maxLength={180} />
              </Field>
              <Field id="careInstructions" label="Care" error={error("careInstructions")}>
                <Input id="careInstructions" {...register("careInstructions")} placeholder="Machine wash cold, dry flat" maxLength={2000} />
              </Field>
            </div>
          </Section>

          <Section title="Pricing" description="Inclusive of GST. A variant can override the price.">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="price" label="Price (₹)" error={error("price")}>
                <Input id="price" inputMode="decimal" aria-invalid={Boolean(error("price"))} {...register("price")} placeholder="2499" />
              </Field>
              <Field id="compareAt" label="Compare-at price (₹)" optional hint="Shows the item as on sale." error={error("compareAt")}>
                <Input id="compareAt" inputMode="decimal" aria-invalid={Boolean(error("compareAt"))} {...register("compareAt")} placeholder="3299" />
              </Field>
            </div>
          </Section>

          <Section title="Images" description="The first image leads the gallery and product cards. Tag an image with a colour to show it when that colour is selected." error={error("images")}>
            <ImageList
              rows={images.fields.map((field, index) => ({ key: field.id, url: watchedImages?.[index]?.url ?? field.url }))}
              colors={colors}
              register={register}
              errors={errors}
              onMove={(from, to) => images.move(from, to)}
              onRemove={(index) => images.remove(index)}
            />
            <ImageAdder productName={watchedName} onAdd={(row) => images.append(row)} />
          </Section>

          <Section
            title="Variants"
            description="Each colour and size is a SKU with its own stock. Variants are never deleted (orders reference them): untick Active to retire one."
            error={error("variants")}
          >
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[56rem] text-sm">
                <thead>
                  <tr className="text-left text-2xs tracking-[0.12em] text-muted uppercase">
                    <th className="px-5 py-2 font-medium">Colour</th>
                    <th className="px-2 py-2 font-medium">Size</th>
                    <th className="px-2 py-2 font-medium">SKU</th>
                    <th className="px-2 py-2 font-medium">Price override</th>
                    <th className="px-2 py-2 font-medium">Low at</th>
                    <th className="px-2 py-2 font-medium">Stock</th>
                    <th className="px-2 py-2 font-medium">Active</th>
                    <th className="px-5 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {variants.fields.map((field, index) => {
                    const row = watchedVariants?.[index];
                    const existing = field.id && row?.id ? stock[row.id] : undefined;
                    const rowError = error(`variants.${index}.colorName`) ?? error(`variants.${index}.colorHex`) ?? error(`variants.${index}.size`) ?? error(`variants.${index}.sku`) ?? error(`variants.${index}.priceOverride`);
                    return (
                      <tr key={field.id} className={cn("border-t border-line align-top", row && !row.isActive && "bg-paper/70 text-muted")}>
                        <td className="px-5 py-2">
                          <div className="flex items-center gap-2">
                            <input type="color" aria-label="Colour swatch" {...register(`variants.${index}.colorHex`)} className="size-8 shrink-0 cursor-pointer border border-line-strong bg-canvas p-0.5" />
                            <Input aria-label="Colour name" {...register(`variants.${index}.colorName`)} className="h-9 min-w-28" maxLength={80} />
                          </div>
                          {rowError ? <p className="mt-1 text-xs text-danger">{rowError}</p> : null}
                        </td>
                        <td className="px-2 py-2">
                          <Input aria-label="Size" {...register(`variants.${index}.size`)} className="h-9 w-24" maxLength={40} />
                        </td>
                        <td className="px-2 py-2">
                          <Input aria-label="SKU" {...register(`variants.${index}.sku`)} placeholder="Auto" className="h-9 w-40 font-mono text-xs uppercase" maxLength={80} />
                        </td>
                        <td className="px-2 py-2">
                          <Input aria-label="Price override in rupees" inputMode="decimal" {...register(`variants.${index}.priceOverride`)} placeholder="—" className="h-9 w-24" />
                        </td>
                        <td className="px-2 py-2">
                          <Input aria-label="Low stock threshold" inputMode="numeric" {...register(`variants.${index}.lowStockThreshold`)} className="h-9 w-16" />
                        </td>
                        <td className="px-2 py-2">
                          {row?.id ? (
                            <span className="inline-block pt-2 text-xs tabular-nums">
                              {existing ? `${existing.stock - existing.reserved} avail.` : "—"}
                              {existing?.reserved ? <span className="text-muted"> ({existing.reserved} held)</span> : null}
                            </span>
                          ) : (
                            <Input aria-label="Opening stock" inputMode="numeric" {...register(`variants.${index}.initialStock`)} className="h-9 w-20" title="Opening stock (recorded in the inventory ledger)" />
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <input type="checkbox" aria-label="Active" {...register(`variants.${index}.isActive`)} className="mt-2.5 size-4 accent-ink" />
                        </td>
                        <td className="px-5 py-2 text-right">
                          {row?.id ? null : (
                            <button type="button" onClick={() => variants.remove(index)} className="mt-1.5 p-1 text-muted hover:text-danger" aria-label="Remove new variant">
                              <Trash2 className="size-4" strokeWidth={1.5} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {variants.fields.length === 0 ? <p className="py-4 text-sm text-muted">No variants yet. Add a colour below to generate its sizes.</p> : null}
            <ColourAdder existing={colors} onAdd={(rows) => variants.append(rows)} />
          </Section>
        </div>

        <div className="min-w-0 space-y-4">
          <Section title="Status">
            <Field id="status" label="Visibility" error={error("status")} hint="Drafts and archived products are hidden from the store, search and recommendations.">
              <NativeSelect id="status" {...register("status")}>
                <option value="DRAFT">Draft</option>
                <option value="ACTIVE">Active (published)</option>
                <option value="ARCHIVED">Archived</option>
              </NativeSelect>
            </Field>
          </Section>
          <Section title="Organisation">
            <div className="space-y-5">
              <Field id="brandId" label="Brand" error={error("brandId")}>
                <NativeSelect id="brandId" aria-invalid={Boolean(error("brandId"))} {...register("brandId")}>
                  <option value="">Choose a brand</option>
                  {options.brands.map((brand) => (
                    <option key={brand.id} value={brand.id}>
                      {brand.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="categoryId" label="Category" error={error("categoryId")}>
                <NativeSelect id="categoryId" aria-invalid={Boolean(error("categoryId"))} {...register("categoryId")}>
                  <option value="">Choose a category</option>
                  {Object.entries(Object.groupBy(options.categories, (category) => category.group)).map(([group, items]) => (
                    <optgroup key={group} label={group}>
                      {(items ?? []).map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="gender" label="Department" error={error("gender")}>
                <NativeSelect id="gender" {...register("gender")}>
                  <option value="UNISEX">Unisex</option>
                  <option value="WOMEN">Women</option>
                  <option value="MEN">Men</option>
                </NativeSelect>
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field id="style" label="Style" error={error("style")}>
                  <Input id="style" list="style-options" {...register("style")} maxLength={60} />
                  <datalist id="style-options">
                    {options.styles.map((style) => (
                      <option key={style} value={style} />
                    ))}
                  </datalist>
                </Field>
                <Field id="fit" label="Fit" optional error={error("fit")}>
                  <Input id="fit" list="fit-options" {...register("fit")} maxLength={60} />
                  <datalist id="fit-options">
                    {options.fits.map((fit) => (
                      <option key={fit} value={fit} />
                    ))}
                  </datalist>
                </Field>
              </div>
              <Field id="tags" label="Tags" optional hint="Comma separated. Used by search and recommendations." error={error("tags")}>
                <Input id="tags" {...register("tags")} placeholder="oversized, heavyweight, everyday" />
              </Field>
            </div>
          </Section>
          <p className="px-1 text-xs leading-relaxed text-muted">Saving rebuilds the search document and refreshes the cached product pages and listings.</p>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas/95 backdrop-blur lg:left-60">
        <div className="mx-auto flex max-w-[90rem] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-10">
          <p className="text-xs text-muted" aria-live="polite">
            {formState.isDirty ? "Unsaved changes" : productId ? "All changes saved" : "New product"}
          </p>
          <div className="flex gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/products">Cancel</Link>
            </Button>
            <Button type="submit" size="sm" loading={pending}>
              {productId ? "Save product" : "Create product"}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

function Section({ title, description, error, children }: { title: string; description?: string; error?: string; children: React.ReactNode }) {
  return (
    <section className="border border-line bg-canvas">
      <header className="border-b border-line px-5 py-4">
        <h2 className="text-sm font-medium">{title}</h2>
        {description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
        {error ? (
          <p role="alert" className="mt-1 text-xs text-danger">
            {error}
          </p>
        ) : null}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function ImageList({
  rows,
  colors,
  register,
  errors,
  onMove,
  onRemove,
}: {
  rows: { key: string; url: string }[];
  colors: string[];
  register: ReturnType<typeof useForm<Values>>["register"];
  errors: Record<string, string[]>;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
}) {
  if (rows.length === 0) return <p className="mb-4 text-sm text-muted">No images yet.</p>;
  return (
    <ul className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((row, index) => (
        <li key={row.key} className="border border-line">
          <div className="relative aspect-[4/5] bg-sand">
            {row.url ? <SmartImage src={unsplashUrl(row.url)} alt="" fill sizes="(min-width: 1024px) 18vw, 45vw" className="object-cover" /> : null}
            {index === 0 ? <span className="absolute top-2 left-2 bg-ink px-2 py-0.5 text-2xs tracking-[0.1em] text-paper uppercase">Cover</span> : null}
            <div className="absolute top-2 right-2 flex gap-1">
              <IconButton label="Move earlier" disabled={index === 0} onClick={() => onMove(index, index - 1)}>
                <ArrowUp className="size-3.5" />
              </IconButton>
              <IconButton label="Move later" disabled={index === rows.length - 1} onClick={() => onMove(index, index + 1)}>
                <ArrowDown className="size-3.5" />
              </IconButton>
              <IconButton label="Remove image" onClick={() => onRemove(index)}>
                <Trash2 className="size-3.5" />
              </IconButton>
            </div>
          </div>
          <div className="space-y-2 p-3">
            <Input aria-label="Alt text" placeholder="Alt text" {...register(`images.${index}.alt`)} className="h-9 text-xs" maxLength={300} />
            <NativeSelect aria-label="Colour" {...register(`images.${index}.colorName`)} className="h-9 text-xs">
              <option value="">Any colour</option>
              {colors.map((color) => (
                <option key={color} value={color}>
                  {color}
                </option>
              ))}
            </NativeSelect>
            {errors[`images.${index}.url`] || errors[`images.${index}.alt`] ? <p className="text-xs text-danger">{(errors[`images.${index}.url`] ?? errors[`images.${index}.alt`])?.[0]}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function IconButton({ label, children, ...props }: { label: string; children: React.ReactNode } & React.ComponentProps<"button">) {
  return (
    <button type="button" aria-label={label} title={label} className="flex size-7 items-center justify-center bg-canvas/90 text-ink transition-colors hover:bg-canvas disabled:opacity-30" {...props}>
      {children}
    </button>
  );
}

function ImageAdder({ productName, onAdd }: { productName: string; onAdd: (row: ImageRow) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [url, setUrl] = useState("");

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/admin/uploads", { method: "POST", body, credentials: "same-origin" });
      const payload = (await response.json()) as { url?: string; error?: { message?: string } };
      if (!response.ok || !payload.url) throw new ApiError(payload.error?.message ?? "Upload failed.", response.status, "UPLOAD_FAILED");
      onAdd({ url: payload.url, alt: productName ? `${productName}` : "Product image", colorName: "" });
      toast.success("Image uploaded");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  return (
    <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" id="image-upload" onChange={(event) => event.target.files?.[0] && upload(event.target.files[0])} />
      <Button type="button" variant="outline" size="sm" loading={uploading} onClick={() => fileInput.current?.click()}>
        <Upload /> Upload image
      </Button>
      <span className="text-xs text-muted">JPEG, PNG, WebP or AVIF · up to 5 MB · at least 400px</span>
      <div className="flex w-full max-w-md items-end gap-2 sm:ml-auto sm:w-auto">
        <div className="flex-1">
          <Label htmlFor="image-url" className="sr-only">
            Image URL
          </Label>
          <Input id="image-url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://images.unsplash.com/photo-…" className="h-9 text-xs" />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!url.trim()}
          onClick={() => {
            const value = url.trim().split("?")[0] ?? "";
            if (!/^https:\/\/images\.unsplash\.com\/photo-[\w-]+$/.test(value)) {
              toast.error("Paste an images.unsplash.com photo URL, or upload a file.");
              return;
            }
            onAdd({ url: value, alt: productName || "Product image", colorName: "" });
            setUrl("");
          }}
        >
          <Link2 /> Add URL
        </Button>
      </div>
    </div>
  );
}

function ColourAdder({ existing, onAdd }: { existing: string[]; onAdd: (rows: VariantRow[]) => void }) {
  const [name, setName] = useState("");
  const [hex, setHex] = useState("#1f1f1f");
  const [set, setSet] = useState<keyof typeof sizeSets>("ALPHA");
  const [stock, setStock] = useState("10");
  const duplicate = existing.some((color) => color.toLowerCase() === name.trim().toLowerCase());
  return (
    <div className="mt-4 border-t border-line pt-4">
      <p className="mb-3 text-xs font-medium">Add a colour</p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="new-colour-name">Colour name</Label>
          <div className="flex items-center gap-2">
            <input type="color" aria-label="Colour swatch" value={hex} onChange={(event) => setHex(event.target.value)} className="size-9 cursor-pointer border border-line-strong bg-canvas p-0.5" />
            <Input id="new-colour-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Washed black" className="h-9 w-40" maxLength={80} />
          </div>
        </div>
        <div>
          <Label htmlFor="new-colour-sizes">Sizes</Label>
          <NativeSelect id="new-colour-sizes" value={set} onChange={(event) => setSet(event.target.value as keyof typeof sizeSets)} className="h-9 w-52 text-xs">
            {Object.entries(sizeSets).map(([key, value]) => (
              <option key={key} value={key}>
                {value.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <Label htmlFor="new-colour-stock">Opening stock / size</Label>
          <Input id="new-colour-stock" inputMode="numeric" value={stock} onChange={(event) => setStock(event.target.value)} className="h-9 w-24" />
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!name.trim() || duplicate}
          onClick={() => {
            onAdd(
              sizeSets[set].sizes.map((size) => ({
                sku: "",
                colorName: name.trim(),
                colorHex: hex,
                size,
                priceOverride: "",
                lowStockThreshold: "5",
                isActive: true,
                initialStock: String(Math.max(0, Number.parseInt(stock, 10) || 0)),
              })),
            );
            setName("");
          }}
        >
          <Plus /> Add {sizeSets[set].sizes.length} variant{sizeSets[set].sizes.length === 1 ? "" : "s"}
        </Button>
      </div>
      {duplicate ? <p className="mt-2 text-xs text-danger">That colour already exists. Add a single variant for an extra size instead.</p> : null}
      <button
        type="button"
        onClick={() => onAdd([{ sku: "", colorName: existing[existing.length - 1] ?? "", colorHex: "#1f1f1f", size: "", priceOverride: "", lowStockThreshold: "5", isActive: true, initialStock: "0" }])}
        className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted underline-offset-4 hover:text-ink hover:underline"
      >
        <Plus className="size-3.5" aria-hidden /> Add a single variant
      </button>
    </div>
  );
}
