import { useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { showFluxAlert } from './ui/ConfirmModal';

export default function RoleSwitcher({ currentRole, currentData, multiRoles, onChangeRole, activeNutriologo, embedded = false }) {
  const [switchingTo, setSwitchingTo] = useState(null);

  const rolesToShow = (multiRoles || []).filter(
    r => (r.data?.objetivo || '').trim() !== 'Mi entrenamiento personal'
  );

  if (!rolesToShow || rolesToShow.length <= 1) return null;

  const handleSwitch = (r) => {
    if (!onChangeRole) {
       console.error('onChangeRole no esta definido en RoleSwitcher');
       return;
    }
    setSwitchingTo(r);
    setTimeout(() => {
        try {
          onChangeRole(r, multiRoles);
        } catch (error) {
          console.error('Error switching role:', error);
          showFluxAlert('Error al cambiar de perfil', error.message);
          setSwitchingTo(null);
        }
    }, 50);
  };

  return (
    <div className={embedded ? "w-full" : "flux-card rounded-2xl p-4 md:p-5"}>
      {!embedded && (
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D]">
            Cambiar Perfil
          </h3>
          <span className="text-xs font-medium text-[#6B7A8D] flux-num">
            {rolesToShow.length} {rolesToShow.length === 1 ? 'rol' : 'roles'}
          </span>
        </div>
      )}
      <div className="flex flex-col gap-2">
        {rolesToShow.map((r, i) => {
          const isCivilRole = r.role === 'cliente' && !r.data?.nutriologo_id;
          const roleIdentifier = isCivilRole ? 'civil' : r.role;
          
          let isActive = false;
          if (currentRole === roleIdentifier) {
            // Si hay currentData, hacemos match exacto por ID para evitar conflictos entre múltiples pacientes
            if (currentData?.id && r.data?.id) {
               isActive = currentData.id === r.data.id;
            } else {
               isActive = true;
            }
          }

          let label = 'Administrativo';
          let contextTag = r.data?.nombre_clinica || '';
          let subNote = '';

          if (r.role === 'cliente') {
             if (r.data?.nutriologo_id) {
               const isCurrentActiveClient = isActive && activeNutriologo;
               let clinic, nutName;
               if (isCurrentActiveClient) {
                 clinic = activeNutriologo.nombre_marca || 'Consultorio';
                 nutName = activeNutriologo.nombre || 'Especialista';
               } else {
                 const isOldFormat = !r.data.nutriologo_nombre;
                 clinic = isOldFormat ? 'Consultorio' : (r.data.nombre_clinica || 'Consultorio');
                 nutName = isOldFormat ? (r.data.nombre_clinica || 'Especialista') : r.data.nutriologo_nombre;
               }
               label = 'Paciente';
               contextTag = clinic;
               subNote = nutName && nutName !== clinic ? nutName : '';
             } else {
               label = 'Atleta Independiente';
               contextTag = '';
             }
          } else if (r.role === 'nutriologo') {
             label = 'Nutriólogo';
             contextTag = r.data?.nombre_marca || '';
          } else if (r.role === 'nutriologo_estudiante') {
             label = 'Nutriólogo Estudiante';
             contextTag = r.data?.nombre_marca || '';
          } else if (r.role === 'staff') {
             label = 'Staff';
             contextTag = '';
          } else if (r.role === 'superadmin') {
             label = 'Superadmin';
             contextTag = 'FLUX';
          }

          const titleDisplay = contextTag ? `${label} · ${contextTag}` : label;
          const isSwitching = switchingTo === r;

          return (
            <button
              key={i}
              type="button"
              disabled={isActive || isSwitching}
              onClick={() => handleSwitch(r)}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl border transition-all cursor-pointer disabled:cursor-default text-left ${
                isActive
                  ? 'border-[var(--brand-primary)]/45 bg-[var(--brand-primary)]/[0.07]'
                  : 'border-[rgba(15,23,42,0.08)] bg-white hover:bg-[#F7F9FC] hover:border-[rgba(15,23,42,0.16)]'
              }`}
            >
              <div className="shrink-0 flex items-center justify-center w-5 h-5">
                {isSwitching ? (
                  <Loader2 size={18} className="animate-spin text-[var(--brand-primary)]" />
                ) : isActive ? (
                  <CheckCircle2 size={19} className="text-[var(--brand-primary)]" />
                ) : (
                  <span className="w-[18px] h-[18px] rounded-full border-2 border-[#CBD5E1] block" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className={`text-sm leading-tight truncate ${isActive ? 'font-bold text-[#0B1929]' : 'font-medium text-[#0B1929]'}`}>
                  {titleDisplay}
                </p>
                {subNote && (
                  <p className="text-[11px] text-[#6B7A8D] truncate mt-0.5">
                    {subNote}
                  </p>
                )}
              </div>

              {isActive && (
                <span className="shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--brand-primary)]/[0.14] text-[var(--brand-primary)]">
                  Activo
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
