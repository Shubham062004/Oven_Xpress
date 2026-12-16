-- Add lunch break timestamps for staff 4-punch daily attendance
ALTER TABLE "Attendance"
  ADD COLUMN IF NOT EXISTS "lunchOut" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lunchIn" TIMESTAMP(3);
