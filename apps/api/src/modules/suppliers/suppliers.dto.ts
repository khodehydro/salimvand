import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** Mobile clients happily send "" for untouched optional fields; treat a
 * blank string as "not provided" instead of failing the mobile pattern. */
const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class SupplierDto {
  @IsString() @MaxLength(150) name!: string;
  @IsOptional() @Transform(emptyToUndefined) @Matches(/^09\d{9}$/) mobile?: string;
  @IsOptional() @Transform(emptyToUndefined) @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @Transform(emptyToUndefined) @IsString() @MaxLength(1000) address?: string;
  @IsOptional() @Transform(emptyToUndefined) @IsString() @MaxLength(30) taxId?: string;
  @IsOptional() @Transform(emptyToUndefined) @IsString() @MaxLength(1000) notes?: string;
}
export class UpdateSupplierDto extends SupplierDto {
  @IsOptional() @IsBoolean() isActive?: boolean;
}
