import * as XLSX from 'xlsx';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const datos = [
    ['repuesto', 'marca', 'modelo', 'categoria', 'precio_costo', 'precio_final'],
    ['Pantalla / modulo', 'Samsung', 'A54', 'Modulo', 10000, ''],
    ['Bateria', 'Apple', 'iPhone 11', 'Bateria', 18000, ''],
    ['Pin de carga tipo C', 'Motorola', 'G54', 'Conector', 5000, ''],
    ['Pantalla', 'Xiaomi', 'Redmi Note 12', 'Modulo', 25000, 60000],
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(datos);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 14 },
    { wch: 18 },
    { wch: 16 },
    { wch: 14 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Precios');

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="plantilla-precios-confix.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
}
