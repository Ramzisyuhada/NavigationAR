import axios from "axios";
import {
  FILE_DOWNLOAD_URL,
  MAP_DETAILS_URL,
  QUERY_URL,
} from "./config";
import type {
  IGetMapsDetailsResponse,
  ILocalizeAndMapDetails,
  ILocalizeResponse,
  MapType,
} from "./types";
import type { CameraIntrinsics } from "./camera";

interface CameraImageData {
  imgBlob: Blob;
  width: number;
  height: number;
}

export async function fileDownload(key: string, accessToken: string) {
  if (!key || !accessToken) {
    console.error("Invalid key or access token");
    return "";
  }

  const response = await axios.get(`${FILE_DOWNLOAD_URL}?key=${key}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (response.status === 200) {
    return response.data.url as string;
  }

  return "";
}

export async function fetchMapDetails(
  mapId: string,
  accessToken: string
): Promise<IGetMapsDetailsResponse | null> {
  try {
    const response = await axios.get(`${MAP_DETAILS_URL}${mapId}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (response.status === 200) {
      return response.data as IGetMapsDetailsResponse;
    }
  } catch (error) {
    console.error("Error fetching map details:", error);
  }

  return null;
}

export async function prepareFormdataAndQuery(
  imgData: CameraImageData,
  cameraIntrinsics: CameraIntrinsics,
  code: string,
  type: MapType,
  accessToken: string
): Promise<ILocalizeAndMapDetails | null> {
  const formData = new FormData();
  formData.append("isRightHanded", "true");
  formData.append("width", `${imgData.width}`);
  formData.append("height", `${imgData.height}`);
  formData.append("px", `${cameraIntrinsics.px}`);
  formData.append("py", `${cameraIntrinsics.py}`);
  formData.append("fx", `${cameraIntrinsics.fx}`);
  formData.append("fy", `${cameraIntrinsics.fy}`);
  formData.append("queryImage", imgData.imgBlob);

  if (type === "map") {
    formData.append("mapCode", code);
  } else if (type === "map-set") {
    formData.append("mapSetCode", code);
  }

  try {
    const response = await axios.post(QUERY_URL, formData, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (response.status !== 200) {
      console.error("Unexpected response status:", response.status);
      return null;
    }

    const data = response.data as ILocalizeResponse;
    if (!data.poseFound) {
      console.warn("Pose not found in the response.");
      return null;
    }

    const queryData = {
      localizeData: data,
    } as ILocalizeAndMapDetails;

    if (data.mapIds && data.mapIds.length > 0) {
      const mapDetails = await fetchMapDetails(data.mapIds[0], accessToken);
      if (mapDetails) {
        queryData.mapDetails = mapDetails;
      } else {
        console.warn("Map details not found for the given map ID.");
      }
    }

    return queryData;
  } catch (error) {
    console.error("Error during query:", error);
    return null;
  }
}
