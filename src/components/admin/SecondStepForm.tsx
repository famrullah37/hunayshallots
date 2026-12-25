import { cancelSecondStep, secondStepAction } from "@/actions/auth";
import SubmitButton from "@/components/admin/SubmitButton";

/** Second step of the login: the code from the authenticator app (or a recovery code). */
export default function SecondStepForm({ error }: { error: boolean }) {
  return (
    <>
      {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">Kode salah atau sudah dipakai. Coba lagi.</div>}
      <form action={secondStepAction} className="space-y-4">
        <div>
          <label htmlFor="code" className="block text-sm font-medium text-gray-700 mb-1">
            Kode dari aplikasi authenticator
          </label>
          <input
            id="code"
            name="code"
            required
            autoFocus
            maxLength={12}
            autoComplete="one-time-code"
            className="w-full px-4 py-2 border border-gray-300 rounded-lg text-center font-mono text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          <p className="mt-1 text-xs text-gray-500">HP hilang? Isi salah satu kode cadangan Anda.</p>
        </div>
        <SubmitButton className="w-full bg-green-700 text-white py-2 rounded-lg font-medium hover:bg-green-800 transition disabled:opacity-60">Masuk</SubmitButton>
      </form>
      <form action={cancelSecondStep} className="mt-3 text-center">
        <button type="submit" className="text-sm text-gray-500 hover:underline">
          Kembali
        </button>
      </form>
    </>
  );
}
