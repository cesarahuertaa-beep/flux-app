import { useState } from "react";
import { Building2 } from "lucide-react";
import { storageUpload, storageDelete } from "../../lib/supabase";
import { cacheMediaUrl, CachedImage } from "../../lib/mediaCache";
import { showFluxAlert } from "../ui/ConfirmModal";
import BrandColorPicker from "../ui/BrandColorPicker";
import PhotoUploadBox from "../ui/PhotoUploadBox";

export default function IdentidadEmpresarialCard({ form, setForm, loading, onSave, isSaving, children, isEstudiante = false, readOnly = false }) {
  const [uploading, setUploading] = useState(false);
  const [tempLogoFile, setTempLogoFile] = useState(null);

  const handleFileChange = async (e) => {
    if (readOnly) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setTempLogoFile(file);
    setUploading(true);
    try {
      const ext = file.name.split('.').pop();
      const path = `${Date.now()}_${Math.random().toString(36).substring(7)}.${ext}`;
      const url = await storageUpload("logos", path, file);
      cacheMediaUrl(url).catch(() => {});

      if (form.logo_url && form.logo_url.includes("storage/v1/object/public/logos/")) {
        const oldPath = form.logo_url.split("/public/logos/")[1];
        if (oldPath) {
          await storageDelete("logos", oldPath).catch(err => console.warn("No se pudo borrar logo anterior", err));
        }
      }

      setForm((prev) => ({ ...prev, logo_url: url }));
      onSave({ ...form, logo_url: url });
    } catch (error) {
      showFluxAlert("Error subiendo logo", error.message);
    }
    setUploading(false);
  };

  const handleRemoveLogo = async () => {
    if (readOnly) return;
    setTempLogoFile(null);
    if (form.logo_url && form.logo_url.includes("storage/v1/object/public/logos/")) {
      const oldPath = form.logo_url.split("/public/logos/")[1];
      if (oldPath) {
        await storageDelete("logos", oldPath).catch(err => console.warn("No se pudo borrar logo", err));
      }
    }
    setForm((prev) => ({ ...prev, logo_url: "" }));
    onSave({ ...form, logo_url: "" });
  };

  const handleColorChange = (newColor) => {
    if (readOnly) return;
    setForm((prev) => ({ ...prev, color_primario: newColor }));
    onSave({ ...form, color_primario: newColor });
  };

  if (loading) {
    return <div className="p-6 bg-white rounded-2xl shadow-sm border border-[#E2E8F0] animate-pulse h-64"></div>;
  }

  const currentLogo = tempLogoFile || form.logo_url;

  return (
    <div className="bg-white px-4 pt-4 pb-4 md:p-6 rounded-none md:rounded-2xl shadow-none md:shadow-sm border-t md:border border-[#E2E8F0] mb-0">
      {/* Logo de la marca arriba centrado */}
      <div className="flex flex-col items-center gap-1.5 mb-4">
        {readOnly ? (
          currentLogo ? (
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden border border-[#CBD5E1] bg-[#F8FAFC] shadow-2xs shrink-0">
              {typeof currentLogo === "string" && currentLogo.startsWith("http") ? (
                <CachedImage src={currentLogo} alt="Logo de la marca" className="w-full h-full object-cover" />
              ) : (
                <img src={currentLogo} alt="Logo de la marca" className="w-full h-full object-cover" />
              )}
            </div>
          ) : (
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] flex items-center justify-center text-[#94A3B8] shrink-0">
              <Building2 size={28} />
            </div>
          )
        ) : (
          <PhotoUploadBox
            value={currentLogo}
            onChange={handleFileChange}
            onRemove={currentLogo ? handleRemoveLogo : null}
            uploading={uploading}
            label="Subir logo"
            size="md"
            shape="square"
          />
        )}
        <p className="text-xs text-[#6B7A8D]">Logo de la marca / consultorio</p>
      </div>

      {/* Título Identidad de Marca abajo del logo */}
      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <h2 className="text-lg md:text-xl font-bold text-[#0B1929] flex items-center gap-2">
          <Building2 size={18} className="text-[var(--brand-primary)]" />
          Identidad de Marca
        </h2>
        {readOnly && (
          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-[#F0F4FA] text-[#6B7A8D] border border-[#E2E8F0]">
            Configuración del titular
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
        <div>
          <label className="block text-sm font-medium text-[#0B1929] mb-1">Nombre de la Marca / Consultorio</label>
          <input 
            type="text" 
            value={form.nombre_marca} 
            readOnly={readOnly}
            disabled={readOnly}
            onChange={e => { if (readOnly) return; const v = e.target.value; setForm((prev) => ({ ...prev, nombre_marca: v })); }}
            onBlur={() => { if (!readOnly) onSave(form); }}
            className={`w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] transition-all ${readOnly ? "opacity-75 cursor-not-allowed" : "focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white"}`}
            placeholder="Ej: NutriFit, FLUX Sport"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[#0B1929] mb-1">Color de Marca</label>
          <BrandColorPicker
            value={form.color_primario || "#1A6FD4"}
            onChange={handleColorChange}
            logoSource={currentLogo}
            disabled={readOnly}
            fullWidth
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[#0B1929] mb-1">Especialidad</label>
          <input 
            type="text" 
            value={form.especialidad} 
            readOnly={readOnly}
            disabled={readOnly}
            onChange={e => { if (readOnly) return; const v = e.target.value; setForm((prev) => ({ ...prev, especialidad: v })); }}
            onBlur={() => { if (!readOnly) onSave(form); }}
            className={`w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] transition-all ${readOnly ? "opacity-75 cursor-not-allowed" : "focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white"}`}
            placeholder="Ej: Nutrición Deportiva"
          />
        </div>
        {!isEstudiante && (
          <div>
            <label className="block text-sm font-medium text-[#0B1929] mb-1">Cédula Profesional</label>
            <input 
              type="text" 
              value={form.cedula} 
              readOnly={readOnly}
              disabled={readOnly}
              onChange={e => { if (readOnly) return; const v = e.target.value; setForm((prev) => ({ ...prev, cedula: v })); }}
              onBlur={() => { if (!readOnly) onSave(form); }}
              className={`w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] transition-all ${readOnly ? "opacity-75 cursor-not-allowed" : "focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white"}`}
              placeholder="Opcional"
            />
          </div>
        )}
        <div>
          <label className="block text-sm font-medium text-[#0B1929] mb-1">Ubicación (Texto corto para el PDF)</label>
          <input 
            type="text" 
            value={form.ubicacion_texto} 
            readOnly={readOnly}
            disabled={readOnly}
            onChange={e => { if (readOnly) return; const v = e.target.value; setForm((prev) => ({ ...prev, ubicacion_texto: v })); }}
            onBlur={() => { if (!readOnly) onSave(form); }}
            className={`w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] transition-all ${readOnly ? "opacity-75 cursor-not-allowed" : "focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white"}`}
            placeholder="Ej: CDMX, Polanco"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-[#0B1929] mb-1">Link de Google Maps (Para tus pacientes)</label>
          <input 
            type="url" 
            value={form.mapa_url} 
            readOnly={readOnly}
            disabled={readOnly}
            onChange={e => { if (readOnly) return; const v = e.target.value; setForm((prev) => ({ ...prev, mapa_url: v })); }}
            onBlur={() => { if (!readOnly) onSave(form); }}
            className={`w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] transition-all ${readOnly ? "opacity-75 cursor-not-allowed" : "focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white"}`}
            placeholder="https://maps.app.goo.gl/..."
          />
        </div>
      </div>
      {children}
      {isSaving && <div className="text-xs text-[#6B7A8D] flex items-center gap-1 mt-2 justify-end"><div className="animate-spin rounded-full h-3 w-3 border-b-2 border-[#6B7A8D]"></div> Guardando...</div>}
    </div>
  );
}
