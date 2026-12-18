/** Pasta dos arquivos recebidos: quem escolhe é o diálogo do sistema (pelo Rust). */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { platform, type DownloadFolder } from "@lib/platform";

const DOWNLOAD_FOLDER_KEY = ["download-folder"];

export const useDownloadFolder = () => {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: DOWNLOAD_FOLDER_KEY,
    queryFn: () => platform.downloadFolder(),
  });
  const onChosen = (folder: DownloadFolder | undefined) => {
    if (folder) queryClient.setQueryData(DOWNLOAD_FOLDER_KEY, folder);
  };
  const pick = useMutation({
    mutationFn: () => platform.pickDownloadFolder(),
    onSuccess: onChosen,
  });
  const reset = useMutation({
    mutationFn: () => platform.resetDownloadFolder(),
    onSuccess: onChosen,
  });
  return { ...query, pick, reset };
};
