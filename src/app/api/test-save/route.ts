import { NextRequest, NextResponse } from "next/server";
import { mkdir, writeFile } from "fs/promises";
import path from "path";

/**
 * POST /api/test-save
 * Menyimpan hasil render audio dari pengujian end-to-end ke public/output/.
 * Body JSON: { name: string, base64: string }
 * Hanya menerima nama file aman dengan ekstensi .mp3 / .wav.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { name?: string; base64?: string };
    const name = body.name ?? "";
    const base64 = body.base64 ?? "";
    if (!/^[A-Za-z0-9._-]+\.(mp3|wav)$/.test(name)) {
      return NextResponse.json({ ok: false, error: "Nama file tidak valid" }, { status: 400 });
    }
    if (!base64 || base64.length > 40_000_000) {
      return NextResponse.json({ ok: false, error: "Data tidak valid / terlalu besar" }, { status: 400 });
    }
    const dir = path.join(process.cwd(), "public", "output");
    await mkdir(dir, { recursive: true });
    const buf = Buffer.from(base64, "base64");
    await writeFile(path.join(dir, name), buf);
    return NextResponse.json({ ok: true, bytes: buf.length, url: `/output/${name}` });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Gagal menyimpan" },
      { status: 500 }
    );
  }
}
