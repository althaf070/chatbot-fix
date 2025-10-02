-- AlterEnum
ALTER TYPE "PetSpecies" ADD VALUE 'RABBIT';
ALTER TYPE "PetSpecies" ADD VALUE 'BIRD';
ALTER TYPE "PetSpecies" ADD VALUE 'OTHER';

ALTER TYPE "PetGender" ADD VALUE 'OTHER';

-- AlterTable
ALTER TABLE "booking_sessions" ADD COLUMN     "slot" TEXT,
ADD COLUMN     "appointment_id" TEXT,
ADD COLUMN     "status" TEXT;