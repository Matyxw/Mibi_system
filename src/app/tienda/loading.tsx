export default function TiendaLoading() {
  return (
    <div className="min-h-screen bg-white text-[#111111] flex flex-col">
      <div className="h-[30px] bg-[#111111]" />
      <div className="h-16 border-b border-[#E8E6E1] px-6 flex items-center justify-between">
        <div className="h-5 w-24 bg-[#F6F5F2]" />
        <div className="h-8 w-36 bg-[#F6F5F2]" />
      </div>
      <div className="max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="space-y-3">
            <div className="aspect-[4/5] bg-[#F6F5F2] border border-[#E8E6E1]" />
            <div className="h-4 w-3/4 bg-[#F6F5F2]" />
            <div className="h-4 w-1/3 bg-[#F6F5F2]" />
          </div>
        ))}
      </div>
    </div>
  );
}
