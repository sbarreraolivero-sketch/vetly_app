import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { 
    Dog, 
    Search, 
    ChevronRight,
    Calendar,
    User
} from 'lucide-react'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { cn } from '@/lib/utils'
import { SubscriptionGuard } from '@/components/auth/SubscriptionGuard'
import { PatientRowSkeleton } from '@/components/ui/Skeleton'
import { GuideBox } from '@/components/ui/GuideBox'

type PatientWithTutor = {
    id: string
    name: string
    species: string
    breed: string | null
    sex: 'M' | 'H' | 'MN' | 'FN'
    created_at: string
    is_sterilized: boolean
    tutors: {
        id: string
        name: string
    } | null
}

export default function Patients() {
    const { profile } = useAuth()
    const navigate = useNavigate()
    const [searchQuery, setSearchQuery] = useState('')
    const [speciesFilter, setSpeciesFilter] = useState<'all' | 'dog' | 'cat' | 'other'>('all')

    // Vía React Query — cacheado entre navegaciones. Volver desde la ficha de un
    // paciente ya no repite la consulta ni muestra spinner.
    const { data: patients = [], isLoading: loading } = useQuery<PatientWithTutor[]>({
        queryKey: ['patients-with-tutor', profile?.clinic_id],
        queryFn: async () => {
            // Paginado completo: antes .limit(500) dejaba fuera a los pacientes más antiguos.
            return await fetchAllRows<any>(() => supabase
                .from('patients')
                .select('*, tutors(id, name)')
                .eq('clinic_id', profile!.clinic_id)
                .is('death_date', null)
                .order('created_at', { ascending: false })
                .order('id'))
        },
        enabled: !!profile?.clinic_id,
    })

    const filteredPatients = useMemo(() => {
        return patients.filter(p => {
            const nameLower = (p.name ?? '').toLowerCase()
            const speciesLower = (p.species ?? '').toLowerCase()
            const matchesSearch =
                nameLower.includes(searchQuery.toLowerCase()) ||
                p.tutors?.name?.toLowerCase().includes(searchQuery.toLowerCase())

            const matchesSpecies =
                speciesFilter === 'all' ||
                (speciesFilter === 'dog' && (speciesLower.includes('canino') || speciesLower.includes('perro') || speciesLower.includes('can'))) ||
                (speciesFilter === 'cat' && (speciesLower.includes('felino') || speciesLower.includes('gato') || speciesLower.includes('michi'))) ||
                (speciesFilter === 'other' && !['canino', 'perro', 'can', 'felino', 'gato', 'michi'].some(s => speciesLower.includes(s)))

            return matchesSearch && matchesSpecies
        })
    }, [patients, searchQuery, speciesFilter])

    const formatSpecies = (species: string | null | undefined) => {
        const s = (species ?? '').toLowerCase()
        if (s.includes('canin') || s.includes('perr') || s.includes('dog')) return 'CANINO'
        if (s.includes('felin') || s.includes('gat') || s.includes('michi')) return 'FELINO'
        return species?.toUpperCase() || '-'
    }

    const getSexLabel = (sex: string) => {
        const s = sex?.toUpperCase()
        if (s === 'M' || s === 'MN') return 'Macho'
        if (s === 'F' || s === 'FN' || s === 'H') return 'Hembra'
        return sex || '-'
    }

    return (
        <SubscriptionGuard>
            <div className="space-y-6 animate-fade-in pb-20">
                {/* Banner */}
                <div className="bg-gradient-to-br from-primary-500 to-primary-700 rounded-2xl overflow-hidden shadow-soft-md">
                    <div className="p-5 sm:p-8">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
                            <div className="flex-1 min-w-0">
                                <p className="text-xs font-black uppercase tracking-widest text-primary-200 mb-1.5">Clínica</p>
                                <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-white">Pacientes</h1>
                                <p className="text-xs sm:text-sm text-primary-100/80 font-light mt-1">Fichas clínicas, tratamientos y evoluciones de todas las mascotas.</p>
                            </div>
                            <div className="hidden sm:flex w-12 h-12 bg-white/15 rounded-2xl items-center justify-center shrink-0">
                                <Dog className="w-6 h-6 text-white" />
                            </div>
                        </div>
                        <div className="flex items-center gap-4 sm:gap-6 flex-wrap mt-5 sm:mt-6 pt-4 sm:pt-5 border-t border-white/10">
                            <div>
                                <p className="text-xl sm:text-2xl font-black text-white">{patients.length}</p>
                                <p className="text-xs font-black text-primary-200 uppercase tracking-widest mt-0.5">Total</p>
                            </div>
                            <div className="w-px h-8 bg-white/15" />
                            <div>
                                <p className="text-xl sm:text-2xl font-black text-white">
                                    {patients.filter(p => { const s = (p.species ?? '').toLowerCase(); return s.includes('canin') || s.includes('perr') }).length}
                                </p>
                                <p className="text-xs font-black text-primary-200 uppercase tracking-widest mt-0.5">Caninos</p>
                            </div>
                            <div className="w-px h-8 bg-white/15" />
                            <div>
                                <p className="text-xl sm:text-2xl font-black text-white">
                                    {patients.filter(p => { const s = (p.species ?? '').toLowerCase(); return s.includes('felin') || s.includes('gat') }).length}
                                </p>
                                <p className="text-xs font-black text-primary-200 uppercase tracking-widest mt-0.5">Felinos</p>
                            </div>
                        </div>
                    </div>
                </div>

                <GuideBox title="Administración de Pacientes" summary="Accede a la ficha clínica y evolución de las mascotas.">
                    <div className="space-y-4">
                        <p>Busca pacientes rápidamente y accede a su historia médica.</p>
                        <ul className="list-disc pl-5 space-y-2">
                            <li>Usa el filtro de especie para encontrar rápidamente los pacientes.</li>
                            <li>Da click en un paciente para ver su ficha clínica y atenciones.</li>
                        </ul>
                    </div>
                </GuideBox>

                {/* Filters */}
                <div className="card-soft p-4 flex flex-col md:flex-row gap-3 items-center">
                    <div className="relative flex-1 w-full">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-charcoal/40" />
                        <input
                            type="text"
                            placeholder="Buscar por nombre de mascota o tutor..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="input-soft pl-10 w-full"
                        />
                    </div>
                    <div className="flex items-center gap-1 bg-silk-beige/40 p-1 rounded-lg flex-shrink-0">
                        {(['all', 'dog', 'cat'] as const).map((f) => (
                            <button
                                key={f}
                                onClick={() => setSpeciesFilter(f)}
                                className={cn(
                                    "px-4 py-1.5 text-xs font-bold uppercase tracking-widest rounded-md transition-all",
                                    speciesFilter === f ? "bg-white text-primary-700 shadow-sm" : "text-charcoal/40 hover:text-charcoal"
                                )}
                            >
                                {f === 'all' ? 'Todos' : f === 'dog' ? 'Caninos' : 'Felinos'}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Table */}
                <div className="card-soft overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-silk-beige bg-ivory">
                                    <th className="text-left py-4 px-6 text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest">Paciente / Especie</th>
                                    <th className="text-left py-4 px-6 text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest">Sexo / Estado</th>
                                    <th className="text-left py-4 px-6 text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest">Tutor Responsable</th>
                                    <th className="text-left py-4 px-6 text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest">Fecha Alta</th>
                                    <th className="text-right py-4 px-6 text-xs font-bold font-bold text-charcoal/40 uppercase tracking-widest">Acciones</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-silk-beige">
                                {loading ? (
                                    <>
                                        <PatientRowSkeleton />
                                        <PatientRowSkeleton />
                                        <PatientRowSkeleton />
                                        <PatientRowSkeleton />
                                        <PatientRowSkeleton />
                                    </>
                                ) : filteredPatients.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="py-20 text-center text-charcoal/50 font-medium">
                                            {searchQuery ? 'No se encontraron mascotas que coincidan' : 'No hay pacientes registrados aún'}
                                        </td>
                                    </tr>
                                ) : (
                                    filteredPatients.map((patient) => (
                                        <tr
                                            key={patient.id}
                                            className="transition-colors group hover:bg-silk-beige/30 cursor-pointer"
                                            onClick={() => navigate(`/app/patients/${patient.id}`)}
                                        >
                                            <td className="py-4 px-6">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-10 h-10 rounded-full bg-ivory flex items-center justify-center border border-silk-beige group-hover:border-primary-200 transition-colors">
                                                        <Dog className="w-5 h-5 text-primary-600" />
                                                    </div>
                                                    <div>
                                                        <p className="font-bold text-charcoal uppercase text-xs tracking-wide group-hover:text-primary-700 transition-colors">
                                                            {patient.name}
                                                        </p>
                                                        <p className="text-xs font-bold text-charcoal/40 font-bold uppercase tracking-widest">
                                                            {formatSpecies(patient.species)} • {patient.breed || 'Sin raza'}
                                                        </p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="py-4 px-6">
                                                <div className="flex flex-col gap-1">
                                                    <span className="text-xs font-extrabold text-charcoal uppercase tracking-tighter">
                                                        {getSexLabel(patient.sex)}
                                                    </span>
                                                    {patient.is_sterilized && (
                                                        <span className="text-[9px] font-bold text-emerald-600 uppercase tracking-widest bg-emerald-50 w-fit px-1.5 py-0.5 rounded-[4px] border border-emerald-100/50">
                                                            CASTRADO/A
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="py-4 px-6">
                                                <div className="flex items-center gap-2">
                                                    <User className="w-3.5 h-3.5 text-charcoal/30" />
                                                    {patient.tutors?.id ? (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation()
                                                                navigate(`/app/tutors?t=${patient.tutors!.id}`, { state: { fromList: true } })
                                                            }}
                                                            className="text-xs font-bold text-primary-700 uppercase tracking-wide underline decoration-primary-300 underline-offset-2 hover:text-primary-900 text-left"
                                                            title="Ver ficha del tutor"
                                                        >
                                                            {patient.tutors.name || 'Sin nombre'}
                                                        </button>
                                                    ) : (
                                                        <span className="text-xs font-bold text-charcoal/80 uppercase tracking-wide">Sin tutor</span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="py-4 px-6">
                                                <div className="flex items-center gap-2">
                                                    <Calendar className="w-3.5 h-3.5 text-charcoal/30" />
                                                    <span className="text-xs font-medium text-charcoal/60">
                                                        {new Date(patient.created_at).toLocaleDateString('es-ES')}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="py-4 px-6 text-right">
                                                <ChevronRight className="w-5 h-5 ml-auto text-charcoal/20 group-hover:text-primary-500 transition-all group-hover:translate-x-1" />
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </SubscriptionGuard>
    )
}
