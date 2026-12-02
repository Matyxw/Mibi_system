export default function TiendaLoading() {
  return (
    <div className="min-h-screen bg-white text-[#18181B] flex flex-col">
      <div className="h-[32px] bg-[#EAB0C8]" />
      <div className="h-16 px-6 flex items-center justify-between">
        <div className="h-6 w-24 rounded-full bg-[#FDF5F8]" />
        <div className="h-9 w-40 rounded-full bg-[#FDF5F8]" />
      </div>
      <div className="max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="space-y-3">
            <div className="aspect-[4/5] rounded-[26px] bg-[#FDF5F8]" />
            <div className="h-4 w-3/4 rounded-full bg-[#FDF5F8]" />
            <div className="h-4 w-1/3 rounded-full bg-[#FDF5F8]" />
          </div>
        ))}
      </div>
    </div>
  );
}
