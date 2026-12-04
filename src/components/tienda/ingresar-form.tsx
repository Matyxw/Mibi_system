'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { buildWhatsappCommercialUrl, requestTiendaData } from '@/lib/tienda-client';

interface IngresarFormProps {
  whatsappComercial: string;
  revokedReason?: boolean;
}

export function IngresarForm({ whatsappComercial, revokedReason = false }: IngresarFormProps) {
  const router = useRouter();
  const [identificador, setIdentificador] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const waUrl = buildWhatsappCommercialUrl(
    whatsappComercial,
    'Hola Mibi, quiero solicitar el enlace privado de acceso mayorista.'
  );

  const handleSubmit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (loading) return;
    setErrorMsg('');
    setLoading(true);

    try {
      const res = await requestTiendaData('/api/tienda/auth/login', {
        method: 'POST',
        body: {
          identificador: identificador.trim(),
          password
        }
      });

      if (!res.ok) {
        setErrorMsg(res.error ?? 'Verificá tu email o CUIT y contraseña e intentá nuevamente.');
        return;
      }

      router.push('/tienda');
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDFE] text-[#1B1718]">
      <div className="h-[3px] w-full bg-[#F4B6CE] shrink-0" aria-hidden="true" />
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2">
        {/* Mitad izquierda fotográfica con marco rubor #FCEBF2 */}
        <div className="hidden lg:flex flex-col justify-between bg-[#FCEBF2] p-8 xl:p-12 border-r border-[#F2DCE6]">
          <div className="relative flex-1 rounded-[18px] overflow-hidden bg-[#FFF4F8] border border-[#E9C1D3]">
            <img
              src="/tienda/productos/poncho-shark-60x60-6514-2.webp"
              alt="Colección verano Mibi en la playa"
              loading="eager"
              fetchPriority="high"
              className="mibi-hero-settle absolute inset-0 w-full h-full object-cover object-[50%_58%]"
            />
          </div>
          <p className="mt-4 text-[12px] font-medium text-[#4E4348]">
            Los diseños más seguros y más lindos para sus primeras experiencias en el agua.
          </p>
        </div>

        {/* Mitad derecha */}
        <div className="flex flex-col justify-between px-6 sm:px-12 lg:px-16 xl:px-24 py-10 bg-[#FFFDFE]">
          <div>
            <img src="/mibi-logo-pink.png" alt="Mibi" className="h-[24px] w-auto" />
          </div>

          <div className="w-full max-w-[420px] mx-auto lg:mx-0 my-auto py-8">
            <h1 className="mibi-display text-[36px] sm:text-[42px] font-medium leading-[1.06] text-[#1B1718]">
              Acceso mayorista
            </h1>
            <p className="mt-2.5 text-[14px] font-normal text-[#4E4348] leading-[1.6]">
              Portal exclusivo para comercios · Colección verano 26/27. Ingresá con tu cuenta para
              ver precios mayoristas, curvas y disponibilidad.
            </p>

            {revokedReason && !errorMsg && (
              <div
                role="status"
                className="mt-5 p-3.5 rounded-[10px] bg-[#FFF4F8] border border-[#E9C1D3] text-[13px] text-[#4E4348] leading-[1.5]"
              >
                Tu sesión fue cerrada o actualizada por administración. Volvé a ingresar con tus datos.
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              <div>
                <label
                  htmlFor="mibi-login-id"
                  className="block text-[12px] font-semibold tracking-[0.02em] text-[#4E4348] mb-2"
                >
                  Email comercial o CUIT
                </label>
                <input
                  id="mibi-login-id"
                  type="text"
                  autoComplete="username"
                  required
                  aria-invalid={Boolean(errorMsg)}
                  aria-describedby={errorMsg ? 'ingresar-error' : undefined}
                  value={identificador}
                  onChange={(e) => setIdentificador(e.target.value)}
                  placeholder="compras@tucomercio.com.ar o 30-..."
                  className="w-full h-11 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[14px] text-[#1B1718] placeholder:text-[#76686F] mibi-tabular focus:outline-none transition-colors duration-200"
                />
              </div>

              <div>
                <label
                  htmlFor="mibi-login-pass"
                  className="block text-[12px] font-semibold tracking-[0.02em] text-[#4E4348] mb-2"
                >
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="mibi-login-pass"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    aria-invalid={Boolean(errorMsg)}
                    aria-describedby={errorMsg ? 'ingresar-error' : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tu contraseña mayorista"
                    className="w-full h-11 pl-3.5 pr-16 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[14px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none transition-colors duration-200"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-0 h-11 inline-flex items-center text-[12px] font-medium text-[#76686F] hover:text-[#1B1718]"
                  >
                    {showPassword ? 'Ocultar' : 'Mostrar'}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div
                  id="ingresar-error"
                  role="alert"
                  className="p-3.5 rounded-[10px] bg-[#FDF5F5] border border-[#F2DCE6] text-[13px] text-[#991B1B]"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="mibi-btn-pink-sweep mt-6 w-full h-12 rounded-full text-[13px] tracking-[0.04em]"
              >
                <span>{loading ? 'Ingresando...' : 'Ingresar a la tienda'}</span>
              </button>
            </form>
          </div>

          <div className="pt-8 border-t border-[#F2DCE6] text-[13px] text-[#4E4348]">
            <span>¿Sos comercio y todavía no tenés acceso? </span>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#1B1718] font-semibold underline underline-offset-4 hover:text-[#4E4348]"
            >
              Pedí tu enlace privado por WhatsApp
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
