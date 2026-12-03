'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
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
    'Hola Mibi, quiero solicitar el enlace privado de acceso mayorista.'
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
      setErrorMsg(res.error ?? 'Verificá tu email o CUIT y contraseña e intentá nuevamente.');
      setLoading(false);
      return;
    }

    router.push('/tienda');
    router.refresh();
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-white text-[#111111]">
      {/* Mitad izquierda fotográfica a sangre completa */}
      <div className="hidden lg:block relative min-h-screen bg-[#F7F6F4] overflow-hidden">
        <img
          src="/tienda/productos/poncho-shark-60x60-6514-2.webp"
          alt="Colección verano Mibi"
          className="absolute inset-0 w-full h-full object-cover object-[50%_58%]"
        />
      </div>

      {/* Mitad derecha editorial */}
      <div className="flex flex-col justify-between px-6 sm:px-12 lg:px-16 xl:px-24 py-10 bg-white">
        <div>
          <img src="/mibi-logo-pink.png" alt="Mibi" className="h-[24px] w-auto" />
        </div>

        <div className="w-full max-w-[420px] mx-auto lg:mx-0 my-auto py-8">
          <h1 className="mibi-serif text-[34px] sm:text-[40px] font-normal leading-[1.05] text-[#111111]">
            Acceso mayorista
          </h1>
          <p className="mt-3 text-[13px] font-normal text-[#525252] leading-[1.6]">
            Ingresá con tu cuenta comercial para ver la colección y realizar pedidos.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div>
              <label
                htmlFor="mibi-login-id"
                className="block text-[11px] uppercase tracking-[0.08em] text-[#767676] mb-2"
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
                className="w-full h-11 px-3.5 bg-white border border-[#D4D4D4] focus:border-[#111111] text-[13px] text-[#111111] placeholder:text-[#767676] mibi-tabular focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mibi-login-pass"
                className="block text-[11px] uppercase tracking-[0.08em] text-[#767676] mb-2"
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
                  className="w-full h-11 pl-3.5 pr-16 bg-white border border-[#D4D4D4] focus:border-[#111111] text-[13px] text-[#111111] placeholder:text-[#767676] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-0 h-11 inline-flex items-center text-[11px] text-[#767676] hover:text-[#111111]"
                >
                  {showPassword ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="p-3 bg-[#FDF5F5] border border-[#E6E6E6] text-[12px] text-[#991B1B]"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-6 w-full h-12 bg-[#111111] text-white text-[12px] uppercase tracking-[0.12em] font-normal hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200 disabled:bg-[#E6E6E6] disabled:text-[#767676]"
            >
              {loading ? 'Ingresando...' : 'Ingresar'}
            </button>
          </form>
        </div>

        <div className="pt-8 border-t border-[#F0F0F0] text-[12px] text-[#767676]">
          <span>¿Sos comercio y todavía no tenés acceso? </span>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#111111] underline underline-offset-4 hover:text-[#525252]"
          >
            Pedí tu enlace privado por WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
}
