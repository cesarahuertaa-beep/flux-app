import React, { useState, useEffect } from "react";
import { User } from "lucide-react";
import { PAISES, ESTADOS_MEXICO } from "../../lib/constants";
import { storageUpload, storageDelete } from "../../lib/supabase";
import { cacheMediaUrl } from "../../lib/mediaCache";
import { CustomSelect } from "../ui/CustomSelect";
import { showFluxAlert } from "../ui/ConfirmModal";
import PhotoUploadBox from "../ui/PhotoUploadBox";
import { splitFullName, joinFullName } from "../../utils/helpers";

export default function DatosPersonalesCard({ form, setForm, loading, onSave, isSaving }) {
  const [uploading, setUploading] = useState(false);
  const [nameParts, setNameParts] = useState(() => splitFullName(form?.nombre, form?.apellidos));

  useEffect(() => {
    const joined = joinFullName(nameParts.nombres, nameParts.apellidos);
    if ((form?.nombre || "").trim() !== joined) {
      setNameParts(splitFullName(form?.nombre, form?.apellidos));
    }
  }, [form?.nombre, form?.apellidos]);

  const handleNamePartChange = (field, value) => {
    const nextParts = { ...nameParts, [field]: value };
    setNameParts(nextParts);
    const fullNombre = joinFullName(nextParts.nombres, nextParts.apellidos);
    const cleanApellidos = (nextParts.apellidos || "").trim() || null;
    setForm((prev) => ({ ...prev, nombre: fullNombre, apellidos: cleanApellidos }));
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      // 1. Subir la nueva imagen
      const ext = file.name.split('.').pop();
      const path = `${Date.now()}_${Math.random().toString(36).substring(7)}.${ext}`;
      const url = await storageUpload("logos", path, file);
      cacheMediaUrl(url).catch(() => {});
      
      // 2. Eliminar la imagen vieja de Supabase Storage para no acumular basura
      if (form.avatar_url && form.avatar_url.includes("storage/v1/object/public/logos/")) {
        const oldPath = form.avatar_url.split("/public/logos/")[1];
        if (oldPath) {
          await storageDelete("logos", oldPath).catch(() => {});
        }
      }

      setForm((prev) => ({ ...prev, avatar_url: url }));
      onSave({ ...form, avatar_url: url });
    } catch (error) {
      showFluxAlert("Error subiendo foto", error.message);
    }
    setUploading(false);
  };

  const handleRemoveAvatar = async () => {
    if (form.avatar_url && form.avatar_url.includes("storage/v1/object/public/logos/")) {
      const oldPath = form.avatar_url.split("/public/logos/")[1];
      if (oldPath) {
        await storageDelete("logos", oldPath).catch(() => {});
      }
    }
    setForm((prev) => ({ ...prev, avatar_url: "" }));
    onSave({ ...form, avatar_url: "" });
  };

  const calcularEdad = (fechaStr) => {
    if (!fechaStr) return "";
    const hoy = new Date();
    const nac = new Date(fechaStr);
    let edad = hoy.getFullYear() - nac.getFullYear();
    const m = hoy.getMonth() - nac.getMonth();
    if (m < 0 || (m === 0 && hoy.getDate() < nac.getDate())) {
      edad--;
    }
    return `${edad} años`;
  };

  if (loading) {
    return <div className="p-6 bg-white rounded-2xl shadow-sm border border-[#E2E8F0] animate-pulse h-64"></div>;
  }

  return (
    <div className="bg-white px-4 pt-4 pb-4 md:p-6 rounded-none md:rounded-2xl shadow-none md:shadow-sm border-t md:border border-[#E2E8F0] mb-0">
      {/* Foto de perfil arriba */}
      <div className="flex flex-col items-center gap-1.5 mb-4">
        <PhotoUploadBox
          value={form.avatar_url}
          onChange={handleFileChange}
          onRemove={form.avatar_url ? handleRemoveAvatar : null}
          uploading={uploading}
          label="Subir foto"
          shape="square"
          size="md"
        />
        <p className="text-xs text-[#6B7A8D]">Foto de perfil</p>
      </div>

      {/* Título Datos Personales abajo de la foto */}
      <h2 className="text-lg md:text-xl font-bold text-[#0B1929] flex items-center gap-2 mb-3">
        <User size={18} className="text-[var(--brand-primary)]" />
        Datos Personales
      </h2>

      {/* Fields Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-[#0B1929] mb-1">Nombre(s)</label>
            <input 
              type="text" 
              value={nameParts.nombres} 
              onChange={e => handleNamePartChange("nombres", e.target.value)}
              onBlur={() => onSave({ ...form, nombre: joinFullName(nameParts.nombres, nameParts.apellidos), apellidos: (nameParts.apellidos || "").trim() || null })}
              className="w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white transition-all"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-[#0B1929] mb-1">Apellido(s)</label>
            <input 
              type="text" 
              value={nameParts.apellidos} 
              onChange={e => handleNamePartChange("apellidos", e.target.value)}
              onBlur={() => onSave({ ...form, nombre: joinFullName(nameParts.nombres, nameParts.apellidos), apellidos: (nameParts.apellidos || "").trim() || null })}
              className="w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white transition-all"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#0B1929] mb-1">Correo Electrónico</label>
            <input 
              type="email" 
              value={form.email} 
              disabled
              className="w-full min-w-0 bg-slate-100 border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#6B7A8D] cursor-not-allowed"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#0B1929] mb-1">Teléfono</label>
            <input 
              type="tel" 
              value={form.telefono} 
              onChange={e => { const v = e.target.value; setForm((prev) => ({ ...prev, telefono: v })); }}
              onBlur={() => onSave(form)}
              className="w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white transition-all"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#0B1929] mb-1">Género</label>
            <CustomSelect 
              value={form.genero} 
              onChange={val => { setForm(p => ({...p, genero: val})); onSave({...form, genero: val}); }}
              placeholder="Selecciona..."
              options={[
                { value: "", label: "Selecciona..." },
                { value: "Femenino", label: "Femenino" },
                { value: "Masculino", label: "Masculino" }
              ]}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#0B1929] mb-1">
              Fecha de Nacimiento {form.fecha_nacimiento && <span className="text-[var(--brand-primary)] font-normal ml-1">({calcularEdad(form.fecha_nacimiento)})</span>}
            </label>
            <input 
              type="date" 
              value={form.fecha_nacimiento} 
              onChange={e => { const v = e.target.value; setForm((prev) => ({ ...prev, fecha_nacimiento: v })); onSave({ ...form, fecha_nacimiento: v }); }}
              className="w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white transition-all"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-sm font-medium text-[#0B1929] mb-1">País</label>
              <CustomSelect 
                value={form.pais} 
                onChange={val => { setForm(p => ({...p, pais: val})); onSave({...form, pais: val}); }}
                placeholder="Selecciona país..."
                options={PAISES}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[#0B1929] mb-1">Estado</label>
              {form.pais === "México" ? (
                <CustomSelect 
                  value={form.estado_provincia} 
                  onChange={val => { setForm(p => ({...p, estado_provincia: val})); onSave({...form, estado_provincia: val}); }}
                  placeholder="Selecciona..."
                  options={[
                    { value: "", label: "Selecciona..." },
                    ...ESTADOS_MEXICO
                  ]}
                />
              ) : (
                <input 
                  type="text" 
                  value={form.estado_provincia} 
                  onChange={e => { const v = e.target.value; setForm((prev) => ({ ...prev, estado_provincia: v })); }}
                  onBlur={() => onSave(form)}
                  placeholder="Provincia/Región"
                  className="w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2 text-[#0B1929] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white transition-all"
                />
              )}
            </div>
          </div>
        </div>
      {isSaving && <div className="text-xs text-[#6B7A8D] flex items-center gap-1 mt-2 justify-end"><div className="animate-spin rounded-full h-3 w-3 border-b-2 border-[#6B7A8D]"></div> Guardando...</div>}
    </div>
  );
}
