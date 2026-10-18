import { prisma, transaction } from "@/server/db/client";
import { NotFoundError, ValidationError } from "@/server/errors";
import { addressSchema } from "@/shared/schemas/address";
import type { AddressDTO } from "@/shared/types/commerce";

/**
 * AddressService. Every query is scoped by userId (no IDOR: another user's address id simply
 * is not found). Orders store a snapshot, so editing or deleting an address never rewrites
 * order history.
 */
const MAX_ADDRESSES = 20;

const select = {
  id: true,
  label: true,
  fullName: true,
  phone: true,
  line1: true,
  line2: true,
  landmark: true,
  city: true,
  state: true,
  postalCode: true,
  countryCode: true,
  isDefault: true,
} as const;

function parse(input: unknown) {
  const result = addressSchema.safeParse(input);
  if (!result.success) throw ValidationError.fromZod(result.error, "Please check the highlighted fields.");
  return result.data;
}

export async function listAddresses(userId: string): Promise<AddressDTO[]> {
  return prisma.address.findMany({ where: { userId }, orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }], select });
}

export async function getAddress(userId: string, addressId: string): Promise<AddressDTO> {
  const address = await prisma.address.findFirst({ where: { id: addressId, userId }, select });
  if (!address) throw new NotFoundError("Address");
  return address;
}

export async function createAddress(userId: string, input: unknown): Promise<AddressDTO> {
  const data = parse(input);
  return transaction(async (tx) => {
    const count = await tx.address.count({ where: { userId } });
    if (count >= MAX_ADDRESSES) throw new ValidationError("You can save up to 20 addresses.");
    const makeDefault = data.isDefault || count === 0;
    if (makeDefault) await tx.address.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    return tx.address.create({ data: { ...data, userId, isDefault: makeDefault, countryCode: "IN" }, select });
  });
}

export async function updateAddress(userId: string, addressId: string, input: unknown): Promise<AddressDTO> {
  const data = parse(input);
  return transaction(async (tx) => {
    const existing = await tx.address.findFirst({ where: { id: addressId, userId }, select: { isDefault: true } });
    if (!existing) throw new NotFoundError("Address");
    if (data.isDefault && !existing.isDefault) await tx.address.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    return tx.address.update({ where: { id: addressId }, data: { ...data, isDefault: data.isDefault || existing.isDefault }, select });
  });
}

export async function setDefaultAddress(userId: string, addressId: string): Promise<void> {
  await transaction(async (tx) => {
    const existing = await tx.address.findFirst({ where: { id: addressId, userId }, select: { id: true } });
    if (!existing) throw new NotFoundError("Address");
    await tx.address.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    await tx.address.update({ where: { id: addressId }, data: { isDefault: true } });
  });
}

export async function deleteAddress(userId: string, addressId: string): Promise<void> {
  await transaction(async (tx) => {
    const existing = await tx.address.findFirst({ where: { id: addressId, userId }, select: { isDefault: true } });
    if (!existing) throw new NotFoundError("Address");
    await tx.address.delete({ where: { id: addressId } });
    if (existing.isDefault) {
      const next = await tx.address.findFirst({ where: { userId }, orderBy: { updatedAt: "desc" }, select: { id: true } });
      if (next) await tx.address.update({ where: { id: next.id }, data: { isDefault: true } });
    }
  });
}

export type AddressSnapshot = Omit<AddressDTO, "id" | "isDefault" | "label">;

/** Frozen copy stored on the order. */
export function snapshotAddress(address: AddressDTO): AddressSnapshot {
  return {
    fullName: address.fullName,
    phone: address.phone,
    line1: address.line1,
    line2: address.line2,
    landmark: address.landmark,
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    countryCode: address.countryCode,
  };
}
