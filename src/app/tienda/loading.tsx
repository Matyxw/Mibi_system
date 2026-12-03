export default function TiendaLoading() {
  return (
    <div
      className="mibi-delayed-loading min-h-screen bg-[#FFFDFE] text-[#1B1718] flex flex-col"
      aria-busy="true"
      aria-label="Cargando colección Mibi"
    >
      <div className="h-[3px] w-full bg-[#F4B6CE]" />
      <div className="h-[57px] border-b border-[#F2DCE6] bg-[#FFFDFE] px-6 lg:px-10 flex items-center justify-between">
        <div className="h-3.5 w-40 rounded-full bg-[#FCEBF2]" />
        <div className="h-5 w-16 rounded-full bg-[#FCEBF2]" />
        <div className="h-7 w-24 rounded-full bg-[#F4B6CE]" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-0 w-full">
        <div className="h-[52vh] min-h-[340px] max-h-[460px] md:h-[56vh] md:min-h-[400px] md:max-h-[520px] bg-[#FFF4F8]" />
        <div className="hidden md:block md:h-[56vh] md:min-h-[400px] md:max-h-[520px] bg-[#FCEBF2]" />
      </div>

      <div className="bg-[#F4B6CE]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-8 md:py-10 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div className="h-12 w-72 rounded-[12px] bg-[#FFF4F8]/60" />
          <div className="h-10 w-64 rounded-full bg-[#FFF4F8]/60" />
        </div>
      </div>

      <div className="h-12 border-b border-[#F2DCE6] bg-[#FFFDFE]" />

      <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-10 py-10 md:py-14 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-16">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="space-y-3">
            <div className="aspect-[4/5] rounded-[12px] bg-[#FFF4F8]" />
            <div className="h-3.5 w-3/4 rounded-full bg-[#FCEBF2]" />
            <div className="h-3 w-1/3 rounded-full bg-[#FCEBF2]" />
          </div>
        ))}
      </div>
    </div>
  );
}
