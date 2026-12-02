'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { buildWhatsappCommercialUrl, requestTiendaData } from '@/lib/tienda-client';

interface IngresarFormProps {
  whatsappComercial: string;
}

export function IngresarForm({ whatsappComercial }: IngresarFormProps) {
  const router = useRouter();
  const [identificador, setIdentificador] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const waUrl = buildWhatsappCommercialUrl(
    whatsappComercial,
    'Hola MIBI, quiero solicitar el enlace privado de acceso mayorista.'
  );

  const handleSubmit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (loading) return;
    setErrorMsg('');
    setLoading(true);

    const res = await requestTiendaData('/api/tienda/auth/login', {
      method: 'POST',
      body: {
        identificador: identificador.trim(),
        password
      }
    });

    if (!res.ok) {
      setErrorMsg(res.error ?? 'Verificá tu email/CUIT y contraseña e intentá nuevamente.');
      setLoading(false);
      return;
    }

    router.push('/tienda');
    router.refresh();
  };

  return (
    <div className="max-w-[1080px] mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#E8E6E1] bg-white">
        {/* Columna visual editorial */}
        <div className="lg:col-span-6 bg-[#FAF9F7] border-b lg:border-b-0 lg:border-r border-[#E8E6E1] flex flex-col justify-between p-6 sm:p-8">
          <div className="space-y-2">
            <p className="mibi-eyebrow text-[#63636B]">MIBI Kids Argentina · B2B</p>
            <h2 className="text-[22px] sm:text-[26px] font-semibold mibi-display-title text-[#111111]">
              Indumentaria técnica UV y línea náutica infantil con reposición directa de fábrica
            </h2>
          </div>

          <div className="my-6 border border-[#E8E6E1] bg-[#F6F5F2] aspect-[4/3] overflow-hidden">
            <img
              src="/tienda/hero-editorial.webp"
              alt="Colección mayorista MIBI Kids"
              className="w-full h-full object-cover"
            />
          </div>

          <p className="text-[12px] text-[#3F3F46] leading-relaxed">
            Precios netos de fábrica, descuentos comerciales por cliente y disponibilidad real de
            talles sincronizada con depósito central.
          </p>
        </div>

        {/* Columna formulario acceso */}
        <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-center">
          <div className="max-w-[400px] w-full mx-auto space-y-6">
            <div className="space-y-1.5">
              <p className="mibi-eyebrow text-[#63636B]">Acceso exclusivo mayorista</p>
              <h1 className="text-[24px] font-semibold mibi-display-title text-[#111111]">
                Ingresar a tu cuenta
              </h1>
              <p className="text-[13px] text-[#3F3F46]">
                Ingresá con el email comercial o CUIT vinculado a tu comercio.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="mibi-login-id"
                  className="block text-[12px] font-medium text-[#111111] mb-1.5"
                >
                  Email comercial o CUIT
                </label>
                <input
                  id="mibi-login-id"
                  type="text"
                  autoComplete="username"
                  required
                  value={identificador}
                  onChange={(e) => setIdentificador(e.target.value)}
                  placeholder="compras@tucomercio.com.ar o 30-..."
                  className="mibi-input"
                />
              </div>

              <div>
                <label
                  htmlFor="mibi-login-pass"
                  className="block text-[12px] font-medium text-[#111111] mb-1.5"
                >
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="mibi-login-pass"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tu contraseña mayorista"
                    className="mibi-input pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-0 top-0 h-11 w-11 inline-flex items-center justify-center text-[#63636B] hover:text-[#111111]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3 bg-[#FEE2E2] border border-[#B91C1C]/30 text-[12px] text-[#B91C1C]"
                >
                  {errorMsg}
                </div>
              )}

              <button type="submit" disabled={loading} className="mibi-btn-primary w-full">
                <span>{loading ? 'Validando acceso...' : 'Ingresar al catálogo'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="pt-5 border-t border-[#E8E6E1] space-y-2">
              <p className="text-[12px] text-[#3F3F46] leading-relaxed">
                Este catálogo es privado para comercios habilitados. Si todavía no tenés enlace de
                alta mayorista o necesitás asistencia con tu clave, escribinos por WhatsApp.
              </p>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#111111] underline underline-offset-4 hover:text-[#3F3F46]"
              >
                Solicitar enlace privado por WhatsApp
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
