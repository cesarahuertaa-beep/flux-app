import { useState } from 'react';
import { RefreshCw, CheckCircle2, User, Loader2 } from 'lucide-react';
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
    <div className={embedded ? "w-full" : "bg-white px-4 pt-4 pb-4 md:p-5 rounded-none md:rounded-2xl border-t md:border border-[rgba(15,23,42,0.08)] md:shadow-[var(--shadow-card)]"}>
      {!embedded && (
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-[#0B1929] flex items-center gap-2">
            <RefreshCw size={16} className="text-[var(--brand-primary)]" /> Cambiar Perfil
          </h3>
          <span className="text-[11px] font-mono text-[#6B7A8D]">{rolesToShow.length} perfiles</span>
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
          let subtitle = r.data?.nombre_clinica || r.data?.nombre || 'Usuario';

          if (r.role === 'cliente') {
             if (r.data?.nutriologo_id) {
               // If this is the active client profile, we can use the live fetched data to bypass cache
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
               
               label = `Paciente de ${clinic}`;
               subtitle = `Nutriólogo: ${nutName}`;
             } else {
               label = 'Atleta Independiente';
               subtitle = r.data?.nombre || 'Usuario';
             }
          } else if (r.role === 'nutriologo') {
             label = 'Nutriólogo';
             subtitle = r.data?.nombre_marca || r.data?.nombre || 'Usuario';
          } else if (r.role === 'nutriologo_estudiante') {
             label = 'Estudiante';
             subtitle = r.data?.nombre_marca || r.data?.nombre || 'Usuario';
          } else if (r.role === 'staff') {
             label = 'Staff';
             subtitle = r.data?.nombre || 'Usuario';
          } else if (r.role === 'superadmin') {
             label = 'Superadmin';
             subtitle = r.data?.nombre || 'Usuario';
          }

          const isSwitching = switchingTo === r;

          return (
            <button
              key={i}
              type="button"
              disabled={isActive || isSwitching}
              onClick={() => handleSwitch(r)}
              className={`flex items-center justify-between px-3.5 py-3.5 rounded-xl border transition-all cursor-pointer disabled:cursor-default ${
                isActive
                  ? 'border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/[0.07]'
                  : 'border-[rgba(15,23,42,0.08)] bg-white hover:bg-[#F7F9FC] hover:border-[rgba(15,23,42,0.16)]'
              }`}
            >
              <div className="text-left min-w-0 flex-1 pr-4">
                <p className={`font-bold text-sm truncate ${isActive ? 'text-[var(--brand-primary)]' : 'text-[#0B1929]'}`}>
                  {label}
                </p>
                <p className={`text-xs mt-0.5 opacity-80 truncate ${isActive ? 'text-[var(--brand-primary)]' : 'text-[#6B7A8D]'}`}>
                  {subtitle}
                </p>
              </div>
              <div className="shrink-0 flex items-center justify-center w-6 h-6">
                {isSwitching ? (
                  <Loader2 size={18} className="animate-spin text-[var(--brand-primary)]" />
                ) : isActive ? (
                  <CheckCircle2 size={20} className="text-[var(--brand-primary)]" />
                ) : (
                  <User size={18} className="text-[#94A3B8]" />
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
